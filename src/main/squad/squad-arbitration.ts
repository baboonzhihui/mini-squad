// Asks the manager whether a group's stopped hand-offs go on. The host starts it, whether or not the
// manager's page is open, and every way it can fail hands the line to its owner.
import { randomUUID } from 'node:crypto'
import type { BotGroupMessage } from '../../shared/bots/bot-group'
import type { BotGroupArbitration } from '../../shared/bots/bot-group-handoff-hold'
import { readSquadArbitration } from '../../shared/bots/squad-arbitration'
import { completedGroupReplies } from '../bots/bot-group-completed-replies'
import { arbitrationRuns, type HandoffManager } from '../bots/bot-group-handoff-hold'
import { settleHandoffArbitration, type HandoffVerdict } from '../bots/bot-group-handoff-settle'
import { readBotGroupRoster } from '../bots/bot-group-roster'
import type { BotGroupRuntime } from '../bots/bot-group-runtime'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { squadArbitrationPrompt, type SquadArbitrationContext } from './squad-arbitration-prompt'
import { defaultSquadManagerHistoryStore } from './squad-manager-history'
import { askSquadManagerOnce } from './squad-manager-question'
import { readSquadManagerProfile, SQUAD_MANAGER_SYSTEM_ROLE } from './squad-manager-session'

/** From the stop to a decision, everything included; past it the owner decides. */
const ARBITRATION_LIMIT_MS = 2 * 60 * 1000

const RECENT_MESSAGES = 60
const PATH_MAX = 16
const REPLIES_MAX = 8
const REQUEST_CHARS = 2_000
const REPLY_CHARS = 1_000

export function handoffManager(runtime: Pick<OrcaRuntimeService, 'bots'>): HandoffManager {
  return {
    id: runtime.bots.systemBot(SQUAD_MANAGER_SYSTEM_ROLE)?.id ?? SQUAD_MANAGER_SYSTEM_ROLE,
    name: readSquadManagerProfile(runtime).name
  }
}

/** Both ends: a reply opens with what it did and closes with what it asks. */
function cut(text: string, max: number): string {
  return text.length > max
    ? `${text.slice(0, max / 2)}\n…\n${text.slice(text.length - max / 2)}`
    : text
}

async function readContext(
  groups: BotGroupRuntime,
  line: BotGroupMessage
): Promise<SquadArbitrationContext> {
  const { groupId, threadId, rootRequestId = line.id, pausedHandoff } = line
  const room = groups.store.room(groupId, threadId)
  const root = groups.store.message(rootRequestId)
  const messages = groups.store
    .roomMessages(groupId, threadId, RECENT_MESSAGES)
    .filter((message) => (message.rootRequestId ?? message.id) === rootRequestId)
  const [roster, replies] = await Promise.all([
    readBotGroupRoster(groups, room, ''),
    completedGroupReplies(groups, messages, { groupId, threadId })
  ])
  const botName = new Map(groups.runtime.bots.list().map((bot) => [bot.id, bot.name]))
  const held = pausedHandoff ? [pausedHandoff, ...(pausedHandoff.also ?? [])] : []
  return {
    group: groups.store.get(groupId).name,
    request: cut(root?.text ?? '', REQUEST_CHARS),
    repeated: pausedHandoff?.arbitration?.repeated === true,
    handoffs: line.pausedAfter ?? 1,
    grants: root?.managerGrants?.times ?? 0,
    members: roster.map(({ names, purpose, paused }) => ({
      name: names[0],
      role: purpose,
      available: !paused
    })),
    path: messages
      .flatMap(({ requester, turns: [turn] }) =>
        requester && turn ? [{ from: requester.name, to: turn.botName }] : []
      )
      .slice(-PATH_MAX),
    replies: messages
      .flatMap(({ turns }) => turns)
      .flatMap(({ operationId, botName: from }) => {
        const text = replies.get(operationId)
        return text ? [{ from, text: cut(text, REPLY_CHARS) }] : []
      })
      .slice(-REPLIES_MAX),
    waiting: held.map(({ operationId, botIds }) => ({
      from:
        messages.flatMap(({ turns }) => turns).find((turn) => turn.operationId === operationId)
          ?.botName ?? '',
      to: botIds.flatMap((id) => botName.get(id) ?? [])
    }))
  }
}

async function judge(
  groups: BotGroupRuntime,
  line: BotGroupMessage,
  signal: AbortSignal
): Promise<HandoffVerdict> {
  const prompt = squadArbitrationPrompt(await readContext(groups, line))
  const answer = await askSquadManagerOnce(
    groups.runtime,
    { title: '群组交接判断', prompt },
    signal
  )
  if ('failure' in answer) {
    return answer
  }
  const read = readSquadArbitration(answer.text)
  if (read.status !== 'ok') {
    console.warn('[squad-manager] no decision in the answer:', read)
    return { failure: 'no-decision' }
  }
  return read.value
}

function stoppedAt(signal: AbortSignal): Promise<HandoffVerdict> {
  return new Promise((resolve) => {
    signal.addEventListener('abort', () => resolve({ failure: 'timeout' }), { once: true })
  })
}

/** The line as it ended, kept in the manager's history as a record, never as anyone's words. */
async function record(
  groups: BotGroupRuntime,
  line: BotGroupMessage,
  { state }: BotGroupArbitration
): Promise<void> {
  const text = groups.store.message(line.id)?.text
  if (text && (state === 'continued' || state === 'redirected' || state === 'needs-you')) {
    await defaultSquadManagerHistoryStore().append({
      id: randomUUID(),
      role: 'assistant',
      text: `「${groups.store.get(line.groupId).name}」 ${text}`,
      createdAt: Date.now(),
      arbitration: { groupId: line.groupId, outcome: state }
    })
  }
}

/** Judges a stopped line and applies the verdict. Never rejects, and never leaves the line waiting
 *  on a judgement that is over. */
export async function arbitrateHandoffs(
  groups: BotGroupRuntime,
  line: BotGroupMessage,
  limitMs = ARBITRATION_LIMIT_MS
): Promise<void> {
  const judging = groups.store.message(line.id)?.pausedHandoff?.arbitration
  // Its owner may have settled the line while this was starting.
  if (judging?.state !== 'judging') {
    return
  }
  const { id } = judging
  const run = new AbortController()
  arbitrationRuns.set(id, run)
  const signal = AbortSignal.any([run.signal, AbortSignal.timeout(limitMs)])
  const settle = (verdict: HandoffVerdict) => settleHandoffArbitration(groups, line, id, verdict)
  const failed = (error: unknown): HandoffVerdict => {
    if (!signal.aborted) {
      console.warn('[squad-manager] could not judge a group’s hand-offs:', error)
    }
    return { failure: signal.aborted ? 'timeout' : 'failed' }
  }
  try {
    const verdict = await Promise.race([
      judge(groups, line, signal).catch(failed),
      stoppedAt(signal)
    ])
    const settled = await settle(verdict).catch((error: unknown) => settle(failed(error)))
    if (settled) {
      await record(groups, line, settled)
    }
  } catch (error) {
    // A line still judging after this is its owner's at the next start.
    console.warn('[squad-manager] could not settle a group’s hand-offs:', error)
  } finally {
    arbitrationRuns.delete(id)
  }
}
