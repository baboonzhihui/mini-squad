// Reserves the turns a member's reply hands off, and wakes their members once they are saved.
import {
  BOT_GROUP_CONTEXT_MAX,
  fitBotGroupContext,
  type BotGroupMessage,
  type BotGroupTurn
} from '../../shared/bots/bot-group'
import { deliverTurn } from './bot-group-delivery'
import { settleMemberAgents } from './bot-group-member-agent'
import { reserveGroupTurns } from './bot-group-turn-reservation'
import type { BotGroupRuntime } from './bot-group-runtime'

/** A finished member turn's reply: whole, as mentions read it, and as saved for room history. */
export type GroupMemberReply = { full: string; saved: string }

/** Saves the reserved lines; run inside the caller's transaction, whose other writes land with them. */
export type CommitWake = () => BotGroupMessage[]

/** Starts the turns on lines already saved. */
export function deliverWoken(groups: BotGroupRuntime, lines: readonly BotGroupMessage[]): void {
  for (const line of lines) {
    for (const wokenTurn of line.turns) {
      void deliverTurn(groups, line, wokenTurn)
    }
  }
}

/** New turns for `botIds` under the request `rootRequestId`, with the room history each has not seen. */
export async function reserveHandoffTurns(
  groups: BotGroupRuntime,
  room: { groupId: string; threadId?: string; rootRequestId: string },
  botIds: readonly string[]
): Promise<{ turns: BotGroupTurn[]; contexts: Map<string, string> }> {
  const { groupId, threadId, rootRequestId } = room
  // A member whose new agent can't start keeps its old chat rather than losing the hand-off.
  await settleMemberAgents(groups, groupId, botIds).catch((error: unknown) =>
    console.warn("[bot-groups] could not move a member to its bot's new agent", error)
  )
  return reserveGroupTurns(
    groups,
    groups.store.room(groupId, threadId),
    threadId,
    groups.runtime.bots.list(),
    botIds,
    undefined,
    rootRequestId
  )
}

/** Turns for `named` under the post `message` serves, on a line each; committing marks the speaking
 *  turn handed off. */
export async function reserveHandoff(
  groups: BotGroupRuntime,
  message: BotGroupMessage,
  turn: BotGroupTurn,
  reply: GroupMemberReply,
  named: readonly { id: string; start: number }[]
): Promise<CommitWake> {
  const targets = named.map(({ id }) => id)
  if (targets.length === 0) {
    return () => {
      markHandedOff(groups, message.id, turn.operationId, [])
      return []
    }
  }
  const { groupId, threadId } = message
  const rootRequestId = message.rootRequestId ?? message.id
  const rootSequence = message.rootSequence ?? message.sequence
  const { turns, contexts } = await reserveHandoffTurns(
    groups,
    { groupId, threadId, rootRequestId },
    targets
  )
  // Each woken member sees the part of the reply that named it, however long the reply or late
  // its history was taken.
  for (const woken of turns) {
    const start = named.find(({ id }) => id === woken.botId)?.start ?? 0
    const context = contexts.get(woken.operationId)
    if (context !== undefined) {
      contexts.set(woken.operationId, withNamingReply(context, turn, reply, start))
    }
  }
  // The marker and each woken line with its owed delivery commit together.
  return () => {
    markHandedOff(groups, message.id, turn.operationId, targets)
    return turns.map((woken) =>
      groups.store.append(
        {
          groupId,
          ...(threadId ? { threadId } : {}),
          rootRequestId,
          rootSequence,
          id: `handoff:${turn.operationId}:${woken.botId}`,
          author: { kind: 'bot' as const, id: turn.botId, name: turn.botName },
          // Room history for the other members; the room line renders from `requester`.
          text: `${turn.botName} asked ${woken.botName}`,
          createdAt: Date.now(),
          requester: { id: turn.botId, name: turn.botName },
          mentioned: true,
          turns: [woken]
        },
        contexts
      )
    )
  }
}

function markHandedOff(
  groups: BotGroupRuntime,
  messageId: string,
  operationId: string,
  handedOff: string[]
): void {
  const source = groups.store.message(messageId)
  if (source) {
    groups.store.update({
      ...source,
      turns: source.turns.map((turn) =>
        turn.operationId === operationId
          ? { ...turn, handedOff: [...(turn.handedOff ?? []), ...handedOff] }
          : turn
      )
    })
  }
}

/** Around a mention past the saved tail of a long reply: what a woken member is asked to do. */
const EXCERPT_BEFORE = 1_000
const EXCERPT_AFTER = 3_000

/** `context` (the quoted history lines) holding the speaker's reply where it names this member: the
 *  saved reply when the mention is in it, else an excerpt around the mention, cut further around
 *  the mention until it alone fits the room-history budget. That line is kept and older lines go
 *  first to fit the rest. */
function withNamingReply(
  context: string,
  speaker: BotGroupTurn,
  reply: GroupMemberReply,
  mentionAt: number
): string {
  const lines: unknown[] = JSON.parse(context)
  const author = { kind: 'bot', id: speaker.botId, name: speaker.botName }
  const savedFrom = reply.full.length - reply.saved.length
  const inSaved = mentionAt >= savedFrom
  const source = inSaved ? reply.saved : reply.full
  const at = inSaved ? mentionAt - savedFrom : mentionAt
  let before = inSaved ? at : EXCERPT_BEFORE
  let after = inSaved ? source.length - at : EXCERPT_AFTER
  let text = excerpt(source, at, before, after)
  while (JSON.stringify([{ author, text }]).length > BOT_GROUP_CONTEXT_MAX) {
    before = Math.floor(before / 2)
    after = Math.floor(after / 2)
    text = excerpt(source, at, before, after)
  }
  const index = lines.findIndex(
    (line) =>
      typeof line === 'object' &&
      line !== null &&
      'text' in line &&
      line.text === text &&
      'author' in line &&
      JSON.stringify(line.author) === JSON.stringify(author)
  )
  return index === -1
    ? fitBotGroupContext([...lines, { author, text }], 1)
    : fitBotGroupContext(lines, lines.length - index)
}

/** `source` from `before` units ahead of `at` to `after` units past it, marked where cut. */
function excerpt(source: string, at: number, before: number, after: number): string {
  const from = Math.max(0, at - before)
  const to = Math.min(source.length, at + after)
  return `${from > 0 ? '…' : ''}${source.slice(from, to)}${to < source.length ? '…' : ''}`
}
