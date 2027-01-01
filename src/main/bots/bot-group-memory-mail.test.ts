import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { BotGroup } from '../../shared/bots/bot-group'
import { OrchestrationDb } from '../runtime/orchestration/db/orchestration-db'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { narrowGroupMailBatch, reserveGroupMailTurn } from './bot-group-peer-requests'
import { runtimeBotGroups } from './bot-group-runtime'
import { endMemoryQueuedTurns } from './bot-group-memory-stop'
import { BOT_ITEM_MAIL_SENDER } from '../../shared/bots/bot-item-mail-sender'
import { groupAutomationReservation, sendBotGroupAutomationRun } from './bot-group-automation-run'

vi.mock('../memory/host-memory', () => ({
  collectHostMemory: async () => ({ availableMemory: 0 })
}))

const SESSION = 'bot-group-member-scout'
const TURN = {
  botId: 'bot-0',
  botName: 'Scout',
  avatar: null,
  agent: 'claude',
  sessionId: SESSION
} as const
const RUN = {
  runId: 'run-1',
  automation: {
    id: 'auto-1',
    name: 'Check',
    enabled: true,
    nextRunAt: 0,
    workspaceId: 'w',
    rrule: '',
    dtstart: 0,
    updatedAt: 0
  },
  trigger: 'manual',
  instructionsLength: 9
} as const

it('reports that an automation was stopped while it waited for memory', async () => {
  const { groups } = room()
  await groups.memoryQueue.wait({
    operationId: 'busy',
    groupId: 'other-room',
    sequence: 1,
    valid: () => true
  })
  const original = groups.store.message('post-1')!
  groups.store.update({
    ...original,
    turns: original.turns.map((turn) => ({ ...turn, reply: null }))
  })
  const send = sendBotGroupAutomationRun(
    groups,
    groups.runtime.bots.list()[0]!,
    SESSION,
    'Run check',
    {
      messageId: 'automation-check'
    }
  )
  const failure = expect(send).rejects.toThrow(
    'The group automation was stopped before it started.'
  )
  await vi.waitFor(() => expect(groups.memoryQueue.has('automation-check')).toBe(true))
  endMemoryQueuedTurns(
    groups,
    'groupTurnInactive',
    (_message, turn) => turn.operationId === 'automation-check'
  )
  await failure
  const reservation = () =>
    groupAutomationReservation(groups.runtime, 'automation-check', 'run-1')?.error
  const post = groups.store.operationMessage('automation-check')!
  groups.store.update({ ...post, automationRun: RUN })
  expect(reservation()).toBe('The group automation was stopped before it started.')
  // A Stop of a turn that did run ends it without this reason.
  groups.store.update({
    ...post,
    automationRun: RUN,
    turns: [{ ...TURN, operationId: 'automation-check', reply: null, outcome: 'cancellation' }]
  })
  expect(reservation()).toBeUndefined()
})

let directory: string
let db: OrchestrationDb
let runId: string

function open() {
  db = new OrchestrationDb(join(directory, 'orchestration.db'))
  const bots = {
    enabled: () => true,
    assertEnabled: () => {},
    list: () => [
      { id: 'bot-0', name: 'Scout', avatar: null, agent: 'claude' },
      { id: 'bot-1', name: 'Writer', avatar: null, agent: 'claude' }
    ]
  }
  const runtime = {
    getOrchestrationDb: () => db,
    getExistingOrchestrationDb: () => db,
    bots,
    notifyBotGroupsChanged: () => {}
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: room reads and recovery only use the runtime ports above.
  const groups = runtimeBotGroups(runtime as unknown as OrcaRuntimeService)
  return { store: groups.store, groups }
}

function start(followUpOf?: string): string {
  return db.createStartingWorkerDispatch({
    creator: { kind: 'system' },
    maxDepth: Number.MAX_SAFE_INTEGER,
    taskSpec: 'w',
    taskRunId: runId,
    startOptions: {},
    ...(followUpOf ? { followUpOf } : {})
  }).dispatch.id
}

beforeEach(() => {
  directory = mkdtempSync(join(tmpdir(), 'orca-room-follow-up-'))
})
afterEach(() => {
  db.close()
  rmSync(directory, { recursive: true, force: true })
})

/** Scout's room, where a human post's turn `op-1` started worker `first`. */
function room() {
  const { store, groups } = open()
  const group: BotGroup = {
    id: 'room-1',
    name: 'Release',
    hostId: 'local',
    revision: 1,
    folder: '/work/release',
    folderWorkspaceId: 'folder:release',
    createdAt: 0,
    members: [{ botId: 'bot-0', sessionId: SESSION }],
    replyMode: { kind: 'all' }
  }
  store.put(group)
  store.append({
    id: 'post-1',
    groupId: group.id,
    author: { kind: 'owner' },
    text: 'Ship it',
    createdAt: 0,
    turns: [{ ...TURN, operationId: 'op-1' }]
  })
  runId = db.createRun({
    objective: 'o',
    coordinatorHandle: 'term_c',
    coordinatorPaneKey: null,
    coordinatorOrcaSessionId: null
  }).id
  const first = start()
  store.bindWorker(first, 'op-1')
  return { groups, first }
}

it('parks delegated mail without holding the owner’s mail, and retains the pending turn across restart', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
  try {
    const { groups, first } = room()
    await groups.memoryQueue.wait({
      operationId: 'busy',
      groupId: 'other-room',
      sequence: 1,
      valid: () => true
    })
    const handoff = db.insertMessage({
      runId,
      from: `dispatch:${start(first)}`,
      to: `orca_session_id:${SESSION}`,
      subject: 'handoff',
      type: 'handoff'
    })
    const assignment = db.insertMessage({
      runId,
      from: BOT_ITEM_MAIL_SENDER,
      to: `orca_session_id:${SESSION}`,
      subject: 'assigned',
      type: 'status',
      orcaAuthored: 'item-mail',
      payload: JSON.stringify({ groupAssignment: true })
    })
    const owner = db.insertMessage({
      runId,
      from: BOT_ITEM_MAIL_SENDER,
      to: `orca_session_id:${SESSION}`,
      subject: 'owner answer',
      type: 'status',
      orcaAuthored: 'item-mail'
    })
    expect(narrowGroupMailBatch(groups, SESSION, [handoff, assignment, owner])).toEqual({
      messages: [owner],
      ended: [],
      held: [handoff.id, assignment.id]
    })
    endMemoryQueuedTurns(groups, 'groupTurnInactive', (message) => message.id.endsWith(handoff.id))
    expect(db.getMessageById(handoff.id)?.delivered_at).not.toBeNull()
    db.close()
    const { groups: restored } = open()
    restored.resumePending()
    await vi.advanceTimersByTimeAsync(1)
    expect(narrowGroupMailBatch(restored, SESSION, [assignment])).toEqual({
      messages: [assignment],
      ended: []
    })
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: reservation reads only the notice's session, operation and mail ids.
    const notice = {
      sessionId: SESSION,
      operationId: 'sent-once',
      body: {
        from: {
          orchestration: { message: 'mail-notice', messages: [{ messageId: assignment.id }] }
        }
      }
    } as never
    reserveGroupMailTurn(restored, notice)
    reserveGroupMailTurn(restored, notice)
    expect(restored.store.mailLine(SESSION, assignment.id)?.turns[0]?.operationId).toBe('sent-once')
    expect(restored.store.pending()).toEqual([])
  } finally {
    vi.useRealTimers()
  }
})
