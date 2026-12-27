// Settles a stopped hand-off chain once: by the manager's verdict or its owner's Continue. Both run in
// the room's queue, so whoever comes second finds the line settled and wakes no one.
import { fitBotGroupContext } from '../../shared/bots/bot-group'
import type { BotGroup, BotGroupMessage } from '../../shared/bots/bot-group'
import type {
  BotGroupArbitration,
  BotGroupHandoffFailure
} from '../../shared/bots/bot-group-handoff-hold'
import { botGroupReplyMentions } from '../../shared/bots/bot-group-mentions'
import { botMentionNames } from '../../shared/bots/bot-mention-names'
import type { SquadArbitration } from '../../shared/bots/squad-arbitration'
import { runKeyedSerializedOperation } from '../../shared/concurrency/keyed-serialized-operations'
import { groupHandoffBreaker } from './bot-group-handoff-breaker'
import { isHold, released, saveHold, takenOver, type HoldLine } from './bot-group-handoff-hold'
import {
  deliverWoken,
  reserveHandoff,
  reserveHandoffTurns,
  type CommitWake
} from './bot-group-handoff-wake'
import { blankMarkdownCode } from './bot-group-reply-prose'
import type { BotGroupRuntime } from './bot-group-runtime'

export type HandoffVerdict =
  | SquadArbitration
  | { failure: BotGroupHandoffFailure; /** What the engine said. */ reason?: string }

type HeldTurn = { operationId: string; botIds: readonly string[] }
type Wake = { commit: CommitWake; from: string; to: readonly string[]; text: string }

/** Whether a member can take a turn of the request `rootSequence` now. */
function wakeable(groups: BotGroupRuntime, room: BotGroup, rootSequence: number) {
  const bots = groups.runtime.bots.list()
  return (botId: string): boolean =>
    room.members.some(
      (member) => member.botId === botId && (member.stoppedThroughSequence ?? 0) < rootSequence
    ) && bots.some((bot) => bot.id === botId && !bot.paused)
}

/** Turns for the members one reply named and the cap held back, as far as they can take one. */
async function heldWake(groups: BotGroupRuntime, held: HeldTurn): Promise<Wake | null> {
  const source = groups.store.operationMessage(held.operationId)
  const turn = source?.turns.find((candidate) => candidate.operationId === held.operationId)
  if (!source || !turn) {
    return null
  }
  const room = groups.store.room(source.groupId, source.threadId)
  const to = held.botIds.filter(wakeable(groups, room, source.rootSequence ?? source.sequence))
  if (to.length === 0) {
    return null
  }
  const text = turn.reply ?? ''
  const named = botGroupReplyMentions(
    await blankMarkdownCode(text),
    room,
    groups.runtime.bots.list(),
    turn.botId
  )
  const commit = await reserveHandoff(
    groups,
    source,
    turn,
    { full: text, saved: text },
    to.map((id) => ({ id, start: named.find((entry) => entry.id === id)?.start ?? 0 }))
  )
  return { commit, from: turn.botId, to, text }
}

async function heldWakes(groups: BotGroupRuntime, line: HoldLine): Promise<Wake[]> {
  const { operationId, botIds, also = [] } = line.pausedHandoff
  const wakes: Wake[] = []
  for (const held of [{ operationId, botIds }, ...also]) {
    const wake = await heldWake(groups, held)
    wakes.push(...(wake ? [wake] : []))
  }
  return wakes
}

/** A turn for the member the manager chose, told what it asked in the manager's own name. */
async function redirectWake(
  groups: BotGroupRuntime,
  line: HoldLine,
  { member, message }: Extract<SquadArbitration, { decision: 'redirect' }>
): Promise<(Wake & { botName: string }) | null> {
  const { groupId, threadId, rootRequestId = line.id, rootSequence = line.sequence } = line
  const room = groups.store.room(groupId, threadId)
  const name = member.replace(/^@/, '').trim().toLowerCase()
  const ready = wakeable(groups, room, rootSequence)
  const bot = groups.runtime.bots
    .list()
    .find((bot) => ready(bot.id) && botMentionNames(bot).some((it) => it.toLowerCase() === name))
  if (!bot || line.author.kind !== 'bot') {
    return null
  }
  const { author } = line
  const { turns, contexts } = await reserveHandoffTurns(
    groups,
    { groupId, threadId, rootRequestId },
    [bot.id]
  )
  const [turn] = turns
  if (!turn) {
    return null
  }
  const text = `@${bot.name} ${message}`
  const history: unknown[] = JSON.parse(contexts.get(turn.operationId) ?? '[]')
  contexts.set(turn.operationId, fitBotGroupContext([...history, { author, text }], 1))
  return {
    from: author.id,
    to: [bot.id],
    text,
    botName: bot.name,
    commit: () => [
      groups.store.append(
        {
          groupId,
          ...(threadId ? { threadId } : {}),
          rootRequestId,
          rootSequence,
          id: `redirect:${line.pausedHandoff.arbitration?.id ?? line.id}`,
          author,
          text: `${author.name} asked ${bot.name}`,
          createdAt: Date.now(),
          requester: { id: author.id, name: author.name },
          mentioned: true,
          turns
        },
        contexts
      )
    ]
  }
}

/** What a verdict comes to now: who it wakes, or the owner's turn when it can wake no one. */
async function planVerdict(
  groups: BotGroupRuntime,
  line: HoldLine,
  verdict: HandoffVerdict
): Promise<{ settled: Partial<BotGroupArbitration>; wakes: Wake[] }> {
  if ('failure' in verdict) {
    return { settled: { state: 'needs-you', ...verdict }, wakes: [] }
  }
  const { reason } = verdict
  if (verdict.decision === 'escalate') {
    return { settled: { state: 'needs-you', reason }, wakes: [] }
  }
  if (!groups.runtime.bots.enabled()) {
    return { settled: { state: 'needs-you', failure: 'bots-off' }, wakes: [] }
  }
  if (verdict.decision === 'redirect') {
    const wake = await redirectWake(groups, line, verdict)
    if (wake) {
      const redirect = { botName: wake.botName, text: verdict.message }
      return { settled: { state: 'redirected', reason, redirect }, wakes: [wake] }
    }
  } else {
    const wakes = await heldWakes(groups, line)
    if (wakes.length > 0) {
      return { settled: { state: 'continued', reason }, wakes }
    }
  }
  return { settled: { state: 'needs-you', failure: 'member-gone' }, wakes: [] }
}

function countWakes(groupId: string, rootRequestId: string, wakes: readonly Wake[]): void {
  for (const { from, to, text } of wakes) {
    for (const botId of to) {
      groupHandoffBreaker.recordAndCheck(groupId, rootRequestId, from, botId, text)
    }
  }
}

/** Applies the manager's verdict to the line it judged; null when its owner settled the line first,
 *  or it was settled already. */
export async function settleHandoffArbitration(
  groups: BotGroupRuntime,
  { id: lineId, groupId }: Pick<BotGroupMessage, 'id' | 'groupId'>,
  arbitrationId: string,
  verdict: HandoffVerdict
): Promise<BotGroupArbitration | null> {
  const done = await runKeyedSerializedOperation(groups.queues, groupId, async () => {
    const line = groups.store.message(lineId)
    const judged = isHold(line) ? line.pausedHandoff.arbitration : undefined
    if (!isHold(line) || judged?.id !== arbitrationId || judged.state !== 'judging') {
      return null
    }
    const { settled, wakes } = await planVerdict(groups, line, verdict)
    const arbitration = { ...judged, ...settled }
    const rootRequestId = line.rootRequestId ?? line.id
    const woken: BotGroupMessage[] = []
    // The grant is spent with the wake it pays for, so a crash can neither lose nor repeat one.
    groups.store.transaction(() => {
      woken.push(...wakes.flatMap(({ commit }) => commit()))
      saveHold(groups, line, { arbitration })
      const root = groups.store.message(rootRequestId)
      if (wakes.length > 0 && root) {
        const managerGrants = {
          times: (root.managerGrants?.times ?? 0) + 1,
          hops: line.pausedAfter ?? 0
        }
        groups.store.update({ ...root, managerGrants })
      }
    })
    if (wakes.length > 0) {
      groupHandoffBreaker.extend(groupId, rootRequestId)
      countWakes(groupId, rootRequestId, wakes)
    }
    groups.changed(groupId)
    return { arbitration, woken }
  })
  deliverWoken(groups, done?.woken ?? [])
  return done?.arbitration ?? null
}

/** The person let a paused chain go on: its count starts over and the members the cap held back
 *  are woken as the reply asked. Returns the names woken. */
export async function resumeGroupHandoffs(
  groups: BotGroupRuntime,
  groupId: string,
  rootRequestId: string,
  pausedMessageId: string | undefined
): Promise<string[]> {
  const woken = await runKeyedSerializedOperation(groups.queues, groupId, async () => {
    groupHandoffBreaker.reset(groupId, rootRequestId)
    const line = pausedMessageId ? groups.store.message(pausedMessageId) : null
    const open = isHold(line) && line.groupId === groupId && !released(line) ? line : null
    const wakes = open ? await heldWakes(groups, open) : []
    const stored: BotGroupMessage[] = []
    groups.store.transaction(() => {
      stored.push(...wakes.flatMap(({ commit }) => commit()))
      if (open) {
        const { arbitration } = open.pausedHandoff
        saveHold(groups, open, {
          ...(arbitration ? { arbitration: takenOver(arbitration) } : {}),
          ...(wakes.length > 0 ? { resumed: true } : {})
        })
      }
      const root = groups.store.message(rootRequestId)
      if (root?.managerGrants) {
        const { managerGrants: _spent, ...rest } = root
        groups.store.update(rest)
      }
    })
    countWakes(groupId, rootRequestId, wakes)
    groups.changed(groupId)
    return stored
  })
  deliverWoken(groups, woken)
  return woken.flatMap((line) => line.turns.map((turn) => turn.botName))
}
