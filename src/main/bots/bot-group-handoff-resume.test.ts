import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { installFakeAppEnvironment } from '../../../config/scripts/test-runtime/environment/vitest-host-ports-setup'
import type { BotGroupTurn } from '../../shared/bots/bot-group'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { OrchestrationDb } from '../runtime/orchestration/db/orchestration-db'
import { arbitrateHandoffs } from '../squad/squad-arbitration'
import { SquadManagerHistoryStore } from '../squad/squad-manager-history'
import type { SquadManagerAnswer } from '../squad/squad-manager-question'
import { groupHandoffBreaker } from './bot-group-handoff-breaker'
import {
  arbitrationRuns,
  openHandoffHold,
  settleInterruptedArbitrations,
  takeOverHandoffs
} from './bot-group-handoff-hold'
import { resumeGroupHandoffs, settleHandoffArbitration } from './bot-group-handoff-settle'
import { handOffGroupMentions } from './bot-group-mention-handoffs'
import { roomChatOf } from './bot-group-room-chat'
import { runtimeBotGroups, type BotGroupRuntime } from './bot-group-runtime'

const delivered = vi.hoisted(() => [] as string[])
const manager = vi.hoisted(() => ({
  asked: 0,
  prompt: '',
  answer: (_signal: AbortSignal): Promise<SquadManagerAnswer> => Promise.reject(new Error('unset'))
}))
vi.mock('./bot-group-delivery', () => ({
  deliverTurn: async (_groups: unknown, _line: unknown, turn: { botName: string }) => {
    delivered.push(turn.botName)
  }
}))
vi.mock('./bot-group-completed-replies', () => ({ completedGroupReplies: async () => new Map() }))
vi.mock('../squad/squad-manager-question', () => ({
  askSquadManagerOnce: (_runtime: unknown, question: { prompt: string }, signal: AbortSignal) => {
    manager.asked += 1
    manager.prompt = question.prompt
    return manager.answer(signal)
  }
}))

let directory: string
let db: OrchestrationDb

beforeEach(() => {
  delivered.length = 0
  manager.asked = 0
  directory = mkdtempSync(join(tmpdir(), 'orca-handoff-resume-'))
  installFakeAppEnvironment({ getPath: () => directory })
  db = new OrchestrationDb(join(directory, 'orchestration.db'))
  groupHandoffBreaker.reset('room-1', 'post-1')
})
afterEach(() => {
  db.close()
  rmSync(directory, { recursive: true, force: true })
})

/** A room of Scout, Writer and Tester. */
function room() {
  const bots = ['Scout', 'Writer', 'Tester'].map((name, index) => ({
    id: `bot-${index}`,
    name,
    folder: `bot-${index}`,
    avatar: null,
    agent: 'claude'
  }))
  const ports = {
    getOrchestrationDb: () => db,
    bots: { assertEnabled: () => {}, enabled: () => true, list: () => bots, systemBot: () => null },
    notifyBotGroupsChanged: () => {}
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: rooms only use the runtime ports below.
  const runtime = ports as unknown as OrcaRuntimeService
  const groups = runtimeBotGroups(runtime)
  groups.store.put({
    id: 'room-1',
    name: 'Release',
    hostId: 'local',
    revision: 1,
    folder: '/work/release',
    folderWorkspaceId: 'folder:release',
    createdAt: 0,
    members: bots.map(({ id }) => ({ botId: id, sessionId: `bot-group-member-${id}` })),
    replyMode: { kind: 'mentions' }
  })
  return { groups, runtime }
}

const turnOf = (operationId: string): BotGroupTurn => ({
  operationId,
  botId: 'bot-0',
  botName: 'Scout',
  avatar: null,
  agent: 'claude',
  sessionId: 'bot-group-member-bot-0',
  reply: 'Checked. @Writer please draft it'
})

function post(groups: BotGroupRuntime) {
  return groups.store.append({
    id: 'post-1',
    groupId: 'room-1',
    author: { kind: 'owner' },
    text: 'Ship it',
    createdAt: 0,
    turns: [turnOf('op-1')]
  })
}

/** Scout's turn `operationId` names Writer once the request has no hand-offs left. */
async function stopChain(groups: BotGroupRuntime, operationId = 'op-1') {
  const message =
    groups.store.operationMessage(operationId) ??
    groups.store.append({
      id: `line-${operationId}`,
      groupId: 'room-1',
      rootRequestId: 'post-1',
      rootSequence: groups.store.message('post-1')!.sequence,
      author: { kind: 'bot', id: 'bot-0', name: 'Scout' },
      text: '',
      createdAt: 0,
      turns: [turnOf(operationId)]
    })
  while (groupHandoffBreaker.recordAndCheck('room-1', 'post-1', 'bot-0', 'bot-1').allowed) {
    // Spend the allowance.
  }
  const turn = turnOf(operationId)
  await handOffGroupMentions(groups, message, turn, { full: turn.reply!, saved: turn.reply! })
}

const holdOf = (groups: BotGroupRuntime, operationId = 'op-1') =>
  groups.store.message(`handoff-paused:${operationId}`)?.pausedHandoff

const decides = (decision: Record<string, string>) => async (): Promise<SquadManagerAnswer> => ({
  text: `\`\`\`squad-arbitration\n${JSON.stringify(decision)}\n\`\`\``,
  agent: 'claude'
})

const resume = (groups: BotGroupRuntime) =>
  resumeGroupHandoffs(groups, 'room-1', 'post-1', 'handoff-paused:op-1')

it('wakes a held member once, whether the manager or its owner lets the chain go on', async () => {
  const { groups } = room()
  post(groups)
  manager.answer = decides({ decision: 'continue', reason: 'Only the draft is left.' })
  await stopChain(groups)
  await vi.waitFor(() => expect(holdOf(groups)?.arbitration?.state).toBe('continued'))
  expect(delivered).toEqual(['Writer'])
  expect(groupHandoffBreaker.getGroupStatus('room-1')).toMatchObject({
    hopCount: 1,
    tripped: false
  })
  expect(await resume(groups)).toEqual([])
  await arbitrateHandoffs(groups, groups.store.message('handoff-paused:op-1')!)
  expect(delivered).toEqual(['Writer'])
  expect(manager.asked).toBe(1)
  // Kept in the manager's history as a record, apart from its talk with its owner.
  const history = new SquadManagerHistoryStore()
  await vi.waitFor(async () =>
    expect(await history.load()).toMatchObject([
      { role: 'assistant', arbitration: { groupId: 'room-1', outcome: 'continued' } }
    ])
  )
  expect(await history.fileQuestion('How is it going?')).toEqual([])
})

it('drops a decision that comes after its owner continued, posted or stopped the room', async () => {
  const { groups } = room()
  post(groups)
  let signal: AbortSignal | undefined
  manager.answer = (aborts) => {
    signal = aborts
    return new Promise(() => {})
  }
  const decideLate = (operationId: string) =>
    settleHandoffArbitration(
      groups,
      { id: `handoff-paused:${operationId}`, groupId: 'room-1' },
      holdOf(groups, operationId)!.arbitration!.id,
      { decision: 'continue', reason: 'Late.' }
    )
  await stopChain(groups)
  await vi.waitFor(() => expect(manager.asked).toBe(1))
  expect(openHandoffHold(groups, { id: 'room-1' })?.state).toBe('judging')
  expect(await resume(groups)).toEqual(['Writer'])
  expect(signal?.aborted).toBe(true)
  expect(await decideLate('op-1')).toBeNull()

  await stopChain(groups, 'op-2')
  await vi.waitFor(() => expect(manager.asked).toBe(2))
  takeOverHandoffs(groups, 'room-1', undefined)
  expect(await decideLate('op-2')).toBeNull()
  await vi.waitFor(() => expect(arbitrationRuns.size).toBe(0))
  expect(delivered).toEqual(['Writer'])
  expect(holdOf(groups)?.resumed).toBe(true)
  expect(holdOf(groups, 'op-2')?.arbitration?.state).toBe('taken-over')
  expect(openHandoffHold(groups, { id: 'room-1' })).toBeNull()
})

it('lets a request go on twice at most, across restarts, until its owner says so', async () => {
  const { groups } = room()
  post(groups)
  manager.answer = decides({ decision: 'continue', reason: 'Still moving.' })
  for (const [index, operationId] of ['op-1', 'op-2'].entries()) {
    await stopChain(groups, operationId)
    await vi.waitFor(() =>
      expect(holdOf(groups, operationId)?.arbitration?.state).toBe('continued')
    )
    expect(delivered).toHaveLength(index + 1)
    groupHandoffBreaker.reset('room-1', 'post-1')
  }
  await stopChain(groups, 'op-3')
  expect(holdOf(groups, 'op-3')?.arbitration).toMatchObject({
    state: 'needs-you',
    failure: 'limit'
  })
  expect(manager.asked).toBe(2)
  expect(delivered).toHaveLength(2)
  await resumeGroupHandoffs(groups, 'room-1', 'post-1', 'handoff-paused:op-3')
  await stopChain(groups, 'op-4')
  await vi.waitFor(() => expect(holdOf(groups, 'op-4')?.arbitration?.state).toBe('continued'))
})

it('sends a redirect to the member it names, in the manager’s name, and only to a member', async () => {
  const { groups } = room()
  post(groups)
  const redirect = { decision: 'redirect', message: 'Run the login test.', reason: 'Untested.' }
  manager.answer = decides({ ...redirect, member: 'Tester' })
  await stopChain(groups)
  await vi.waitFor(() => expect(delivered).toEqual(['Tester']))
  const line = groups.store.message(`redirect:${holdOf(groups)?.arbitration?.id}`)!
  expect(line.author).toEqual({ kind: 'bot', id: 'squad-manager', name: '管家' })
  expect(groups.store.pendingContext(line.turns[0].operationId)).toContain(
    '@Tester Run the login test.'
  )
  manager.answer = decides({ ...redirect, member: 'Stranger' })
  await stopChain(groups, 'op-2')
  await vi.waitFor(() =>
    expect(holdOf(groups, 'op-2')?.arbitration).toMatchObject({
      state: 'needs-you',
      failure: 'member-gone'
    })
  )
  expect(delivered).toEqual(['Tester'])
})

it('asks its owner whenever the manager gives no decision, and Continue still wakes', async () => {
  const { groups } = room()
  post(groups)
  const never = () => new Promise<SquadManagerAnswer>(() => {})
  manager.answer = never
  await stopChain(groups)
  const line = groups.store.message('handoff-paused:op-1')!
  await vi.waitFor(() => expect(manager.asked).toBe(1))
  await arbitrateHandoffs(groups, line, 10)
  expect(holdOf(groups)?.arbitration).toMatchObject({ state: 'needs-you', failure: 'timeout' })
  expect(openHandoffHold(groups, { id: 'room-1' })?.state).toBe('waiting')
  expect(await resume(groups)).toEqual(['Writer'])

  const cases = [
    ['no-decision', async () => ({ text: 'Looks fine to me.', agent: 'claude' as const })],
    ['no-engine', async () => ({ failure: 'no-engine' as const })],
    ['failed', () => Promise.reject(new Error('engine crashed'))]
  ] as const
  for (const [failure, answer] of cases) {
    manager.answer = answer
    await stopChain(groups, failure)
    await vi.waitFor(() =>
      expect(holdOf(groups, failure)?.arbitration).toMatchObject({ state: 'needs-you', failure })
    )
    await resumeGroupHandoffs(groups, 'room-1', 'post-1', `handoff-paused:${failure}`)
  }
  expect(delivered).toHaveLength(4)
})

it('gives its owner a judgement a restart cut off', async () => {
  const { groups } = room()
  post(groups)
  const arbitration = { id: 'cut-off', state: 'judging' as const, manager: '管家' }
  groups.store.append({
    id: 'handoff-paused:op-1',
    groupId: 'room-1',
    rootRequestId: 'post-1',
    author: { kind: 'bot', id: 'squad-manager', name: '管家' },
    text: '',
    createdAt: 0,
    pausedAfter: 12,
    pausedHandoff: { operationId: 'op-1', botIds: ['bot-1'], arbitration },
    turns: []
  })
  settleInterruptedArbitrations(groups)
  expect(holdOf(groups)?.arbitration).toMatchObject({ state: 'needs-you', failure: 'restarted' })
  expect(manager.asked).toBe(0)
  expect(await resume(groups)).toEqual(['Writer'])
})

it('keeps an item handed to a fellow member in the room they share', () => {
  const { runtime } = room()
  expect(roomChatOf(runtime, 'bot-group-member-bot-0', 'bot-1')).toBe('bot-group-member-bot-1')
  expect(roomChatOf(runtime, 'bot-group-member-bot-0', 'bot-9')).toBeUndefined()
  expect(roomChatOf(runtime, 'home-chat', 'bot-1')).toBeUndefined()
})
