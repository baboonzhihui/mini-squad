// A member's reply that names other members as @Name wakes them under the same person's post.
import {
  BOT_GROUP_CONTEXT_MAX,
  fitBotGroupContext,
  type BotGroupMessage,
  type BotGroupTurn
} from '../../shared/bots/bot-group'
import { botGroupReplyMentions } from '../../shared/bots/bot-group-mentions'
import { startsBotGroupRequest } from '../../shared/bots/bot-group-schema'
import { runKeyedSerializedOperation } from '../../shared/concurrency/keyed-serialized-operations'
import { deliverTurn } from './bot-group-delivery'
import { groupHandoffBreaker } from './bot-group-handoff-breaker'
import { settleMemberAgents } from './bot-group-member-agent'
import { blankMarkdownCode } from './bot-group-reply-prose'
import { reserveGroupTurns } from './bot-group-turn-reservation'
import type { BotGroupRuntime } from './bot-group-runtime'

/** A finished member turn's reply: whole, as mentions read it, and as saved for room history. */
export type GroupMemberReply = { full: string; saved: string }

/** Wakes each member `reply` names, on a line of its own under the post `message` serves; mail
 *  turns (peer replies, worker reports) follow mentions too, and a person's Stop ends the chain. */
export async function handOffGroupMentions(
  groups: BotGroupRuntime,
  message: BotGroupMessage,
  turn: BotGroupTurn,
  reply: GroupMemberReply
): Promise<void> {
  const rootRequestId = message.rootRequestId ?? message.id
  const rootSequence = message.rootSequence ?? message.sequence
  const { groupId, threadId } = message
  const woken = await runKeyedSerializedOperation(groups.queues, groupId, async () => {
    // A turn's hand-offs are reserved once; a replayed end finds them marked and wakes no one.
    const speaking = groups.store
      .message(message.id)
      ?.turns.find((candidate) => candidate.operationId === turn.operationId)
    const root = groups.store.message(rootRequestId)
    if (!speaking || speaking.handedOff || !root || !startsBotGroupRequest(root)) {
      return []
    }
    const room = groups.store.room(groupId, threadId)
    // A person's Stop after the post holds every member; the speaker must be the same member session.
    const active = (botId: string, sessionId?: string) =>
      room.members.some(
        (member) =>
          member.botId === botId &&
          (sessionId === undefined || member.sessionId === sessionId) &&
          (member.stoppedThroughSequence ?? 0) < rootSequence
      )
    // A member this turn already mailed (a peer request, or its answer to the requester) wakes on
    // that mail, so naming it too would start a second turn.
    const mailed = new Set(speaking.mailed)
    const requester = groups.store.message(message.id)?.requester
    if (speaking.answer !== undefined && requester) {
      mailed.add(requester.id)
    }
    const bots = groups.runtime.bots.list()
    const named = active(turn.botId, turn.sessionId)
      ? botGroupReplyMentions(await blankMarkdownCode(reply.full), room, bots, turn.botId).filter(
          ({ id }) =>
            active(id) && !mailed.has(id) && bots.some((bot) => bot.id === id && !bot.paused)
        )
      : []
    const held: { ids: string[]; hopCount: number; summary: string } = {
      ids: [],
      hopCount: 0,
      summary: ''
    }
    const allowed = named.filter(({ id }) => {
      const decision = groupHandoffBreaker.recordAndCheck(
        groupId,
        rootRequestId,
        turn.botId,
        id,
        reply.full
      )
      if (!decision.allowed) {
        held.ids.push(id)
        held.hopCount = decision.hopCount
        held.summary = decision.summary
      }
      return decision.allowed
    })
    // Saved empty too: a replay after a named member resumes or joins still wakes no one.
    const stored = await wakeNamed(groups, message, turn, reply, allowed)
    if (held.ids.length > 0) {
      groups.store.append({
        groupId,
        ...(threadId ? { threadId } : {}),
        rootRequestId,
        rootSequence,
        id: `handoff-paused:${turn.operationId}`,
        author: { kind: 'bot' as const, id: turn.botId, name: turn.botName },
        text: held.summary,
        createdAt: Date.now(),
        pausedAfter: Math.max(1, held.hopCount),
        pausedHandoff: { operationId: turn.operationId, botIds: held.ids },
        turns: []
      })
      groups.changed(groupId)
    }
    return stored
  })
  deliverWoken(groups, woken)
}

function deliverWoken(groups: BotGroupRuntime, lines: readonly BotGroupMessage[]): void {
  for (const line of lines) {
    for (const wokenTurn of line.turns) {
      void deliverTurn(groups, line, wokenTurn)
    }
  }
}

/** Wakes `named` under the post `message` serves, on a line each, and marks the turn handed off. */
async function wakeNamed(
  groups: BotGroupRuntime,
  message: BotGroupMessage,
  turn: BotGroupTurn,
  reply: GroupMemberReply,
  named: readonly { id: string; start: number }[]
): Promise<BotGroupMessage[]> {
  const targets = named.map(({ id }) => id)
  if (targets.length === 0) {
    markHandedOff(groups, message.id, turn.operationId, [])
    return []
  }
  const { groupId, threadId } = message
  const rootRequestId = message.rootRequestId ?? message.id
  const rootSequence = message.rootSequence ?? message.sequence
  // A member whose new agent can't start keeps its old chat rather than losing the hand-off.
  await settleMemberAgents(groups, groupId, targets).catch((error: unknown) =>
    console.warn("[bot-groups] could not move a member to its bot's new agent", error)
  )
  const { turns, contexts } = await reserveGroupTurns(
    groups,
    groups.store.room(groupId, threadId),
    threadId,
    groups.runtime.bots.list(),
    targets,
    undefined,
    rootRequestId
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
  const stored: BotGroupMessage[] = []
  // The marker and each woken line with its owed delivery commit together.
  groups.store.transaction(() => {
    markHandedOff(groups, message.id, turn.operationId, targets)
    for (const woken of turns) {
      stored.push(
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
  })
  groups.changed(groupId)
  return stored
}

/** The person let a paused chain go on: its count starts over and the members the cap held back
 *  are woken as the reply asked. Returns the names woken. */
export async function resumeGroupHandoffs(
  groups: BotGroupRuntime,
  groupId: string,
  rootRequestId: string,
  pausedMessageId: string | undefined
): Promise<string[]> {
  groupHandoffBreaker.reset(groupId, rootRequestId)
  const woken = await runKeyedSerializedOperation(groups.queues, groupId, async () => {
    const paused = pausedMessageId ? groups.store.message(pausedMessageId) : null
    const held = paused?.pausedHandoff
    const source = held ? groups.store.operationMessage(held.operationId) : null
    const turn = source?.turns.find((candidate) => candidate.operationId === held?.operationId)
    if (!paused || !held || held.resumed || !source || !turn || paused.groupId !== groupId) {
      return []
    }
    const room = groups.store.room(groupId, source.threadId)
    const bots = groups.runtime.bots.list()
    const rootSequence = source.rootSequence ?? source.sequence
    const ready = held.botIds.filter(
      (id) =>
        room.members.some(
          (member) => member.botId === id && (member.stoppedThroughSequence ?? 0) < rootSequence
        ) && bots.some((bot) => bot.id === id && !bot.paused)
    )
    if (ready.length === 0) {
      return []
    }
    const text = turn.reply ?? ''
    const named = botGroupReplyMentions(await blankMarkdownCode(text), room, bots, turn.botId)
    const stored = await wakeNamed(
      groups,
      source,
      turn,
      { full: text, saved: text },
      ready.map((id) => ({ id, start: named.find((entry) => entry.id === id)?.start ?? 0 }))
    )
    for (const id of ready) {
      groupHandoffBreaker.recordAndCheck(groupId, rootRequestId, turn.botId, id, text)
    }
    groups.store.update({ ...paused, pausedHandoff: { ...held, resumed: true } })
    groups.changed(groupId)
    return stored
  })
  deliverWoken(groups, woken)
  return woken.flatMap((line) => line.turns.map((turn) => turn.botName))
}

/** Records that a member's turn sent a peer request to `botId`; a send from no room turn has none. */
export function noteGroupTurnMailed(
  groups: BotGroupRuntime,
  operationId: string | undefined,
  botId: string
): void {
  const message = operationId ? groups.store.operationMessage(operationId) : null
  if (!message) {
    return
  }
  groups.store.update({
    ...message,
    turns: message.turns.map((turn) =>
      turn.operationId === operationId && !turn.mailed?.includes(botId)
        ? { ...turn, mailed: [...(turn.mailed ?? []), botId] }
        : turn
    )
  })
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
