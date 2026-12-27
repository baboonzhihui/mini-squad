// The line a stopped hand-off chain leaves in the room: whom it holds back and who decides next.
// Every change to one runs in the room's queue.
import { randomUUID } from 'node:crypto'
import type { BotGroup, BotGroupMessage, BotGroupTurn } from '../../shared/bots/bot-group'
import type { BotGroupArbitration } from '../../shared/bots/bot-group-handoff-hold'
import { managerMayGrant } from './bot-group-handoff-breaker'
import { handoffHoldText } from './bot-group-handoff-text'
import type { BotGroupRuntime } from './bot-group-runtime'

/** Who judges stopped chains, as the room names it; its id is made up until its bot exists. */
export type HandoffManager = { id: string; name: string }

/** A line in its room, with what it holds back. */
export type HoldLine = BotGroupMessage & {
  pausedHandoff: NonNullable<BotGroupMessage['pausedHandoff']>
}

/** Judgements under way on this host: a line `judging` without one was cut off by a restart. */
export const arbitrationRuns = new Map<string, AbortController>()

/** In-flight turns still end after a chain stops, so its line may not be the room's newest. */
const RECENT_LINES = 20

export function isHold(message: BotGroupMessage | null | undefined): message is HoldLine {
  return message?.pausedHandoff !== undefined
}

function recentHolds(groups: BotGroupRuntime, groupId: string, threadId?: string): HoldLine[] {
  return groups.store.roomMessages(groupId, threadId, RECENT_LINES).filter(isHold)
}

/** Settled for good: its members were woken, or others in their place. */
export function released({ pausedHandoff: { resumed, arbitration } }: HoldLine): boolean {
  return (
    resumed === true || arbitration?.state === 'continued' || arbitration?.state === 'redirected'
  )
}

/** Saves how the line stands, and its words with it. */
export function saveHold(
  groups: BotGroupRuntime,
  line: HoldLine,
  change: Partial<HoldLine['pausedHandoff']>
): void {
  const pausedHandoff = { ...line.pausedHandoff, ...change }
  const { arbitration } = pausedHandoff
  const text = arbitration ? handoffHoldText(arbitration, line.pausedAfter ?? 1) : line.text
  groups.store.update({ ...line, pausedHandoff, text })
}

/** Saves the members a stopped chain holds back, on the chain's open line when it has one. Returns a
 *  new line for the manager to judge. Runs in the caller's transaction. */
export function holdHandoffs(
  groups: BotGroupRuntime,
  message: BotGroupMessage,
  turn: BotGroupTurn,
  held: { botIds: string[]; hopCount: number; repeated: boolean },
  manager: HandoffManager
): BotGroupMessage | null {
  const { groupId, threadId } = message
  const rootRequestId = message.rootRequestId ?? message.id
  const open = recentHolds(groups, groupId, threadId).findLast(
    (line) =>
      line.rootRequestId === rootRequestId && line.pausedHandoff.arbitration && !released(line)
  )
  const holding = { operationId: turn.operationId, botIds: held.botIds }
  if (open) {
    const { pausedHandoff } = open
    groups.store.update({
      ...open,
      pausedHandoff: { ...pausedHandoff, also: [...(pausedHandoff.also ?? []), holding] }
    })
    return null
  }
  const grants = groups.store.message(rootRequestId)?.managerGrants
  const judging = managerMayGrant(grants, held.hopCount)
  const pausedAfter = Math.max(1, (grants?.hops ?? 0) + held.hopCount)
  const arbitration: BotGroupArbitration = {
    id: randomUUID(),
    state: judging ? 'judging' : 'needs-you',
    manager: manager.name,
    ...(held.repeated ? { repeated: true } : {}),
    ...(judging ? {} : { failure: 'limit' })
  }
  const stored = groups.store.append({
    groupId,
    ...(threadId ? { threadId } : {}),
    rootRequestId,
    rootSequence: message.rootSequence ?? message.sequence,
    id: `handoff-paused:${turn.operationId}`,
    author: { kind: 'bot', ...manager },
    text: handoffHoldText(arbitration, pausedAfter),
    createdAt: Date.now(),
    pausedAfter,
    pausedHandoff: { ...holding, arbitration },
    turns: []
  })
  return judging ? stored : null
}

/** The owner acted: a judgement still under way stops, and its verdict will change nothing. */
export function takenOver(arbitration: BotGroupArbitration): BotGroupArbitration {
  if (arbitration.state !== 'judging') {
    return arbitration
  }
  arbitrationRuns.get(arbitration.id)?.abort()
  return { ...arbitration, state: 'taken-over' }
}

/** The owner posted in this room or stopped it, so the manager no longer decides there. `stops`
 *  leaves a line whose held members another Stop didn't cover. Runs in the room's queue. */
export function takeOverHandoffs(
  groups: BotGroupRuntime,
  groupId: string,
  threadId: string | undefined,
  stops: (botId: string) => boolean = () => true
): void {
  for (const line of recentHolds(groups, groupId, threadId)) {
    const { arbitration, botIds, also = [] } = line.pausedHandoff
    if (
      arbitration?.state === 'judging' &&
      [...botIds, ...also.flatMap((held) => held.botIds)].every(stops)
    ) {
      saveHold(groups, line, { arbitration: takenOver(arbitration) })
    }
  }
}

function roomIds(group: Pick<BotGroup, 'threads'>): (string | undefined)[] {
  return [undefined, ...(group.threads ?? []).map((thread) => thread.id)]
}

/** At startup: a judgement the last run never finished is its owner's to make. */
export function settleInterruptedArbitrations(groups: BotGroupRuntime): void {
  for (const group of groups.store.list()) {
    for (const line of roomIds(group).flatMap((id) => recentHolds(groups, group.id, id))) {
      const { arbitration } = line.pausedHandoff
      if (arbitration?.state === 'judging' && !arbitrationRuns.has(arbitration.id)) {
        saveHold(groups, line, {
          arbitration: { ...arbitration, state: 'needs-you', failure: 'restarted' }
        })
        groups.changed(group.id)
      }
    }
  }
}

/** Where the group's newest requests stand: stopped until their owner decides, with why and in which
 *  thread, or being judged; null when hand-offs run. Of several the newest counts, and a newer post
 *  of the owner's leaves an older stop behind. */
export function openHandoffHold(
  groups: Pick<BotGroupRuntime, 'store'>,
  group: Pick<BotGroup, 'id' | 'threads'>
): { state: 'judging' | 'waiting'; text: string; threadId?: string } | null {
  const holds = roomIds(group)
    .flatMap((threadId) => {
      const lines = groups.store.roomMessages(group.id, threadId, RECENT_LINES)
      const post = lines.findLastIndex(
        (line) => line.author.kind === 'owner' && !line.automationRun
      )
      const line = lines.slice(post + 1).findLast(isHold)
      const state = line?.pausedHandoff.arbitration?.state
      return !line || released(line) || state === 'taken-over'
        ? []
        : [
            {
              state: state === 'judging' ? ('judging' as const) : ('waiting' as const),
              text: line.text,
              ...(threadId ? { threadId } : {}),
              at: line.createdAt
            }
          ]
    })
    .toSorted((a, b) => b.at - a.at)
  return holds.find((hold) => hold.state === 'waiting') ?? holds[0] ?? null
}
