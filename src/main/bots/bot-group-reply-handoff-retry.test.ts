import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { AgentJournalRenderItem } from '../../shared/agent-session/journal/agent-session-journal-types'
import { OrchestrationDb } from '../runtime/orchestration/db/orchestration-db'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import {
  canHideQuietBotGroupMessage,
  isQuietBotGroupWake
} from '../../shared/bots/bot-group-quiet-wake'
import { groupHandoffBreaker } from './bot-group-handoff-breaker'
import { noteBotGroupMemberReply, resumeBotGroupReplies } from './bot-group-latest'
import type * as MentionHandoffs from './bot-group-mention-handoffs'
import { runtimeBotGroups } from './bot-group-runtime'

const delivered = vi.hoisted((): string[] => [])
const handoffHook = vi.hoisted(
  (): {
    failOnce: boolean
    failAlways: boolean
    calls: number
    onCall: (() => void) | null
  } => ({
    failOnce: false,
    failAlways: false,
    calls: 0,
    onCall: null
  })
)
const snapshot = vi.hoisted(
  (): {
    value: {
      items: AgentJournalRenderItem[]
      submissions: {
        clientMessageId: string
        providerItemId: string
        dispatchState: 'accepted'
      }[]
    }
  } => ({
    value: {
      items: [],
      submissions: []
    }
  })
)

vi.mock('./bot-chat-session', () => ({
  requireStructuredHost: async () => ({
    journalReads: async () => ({
      operationWindow: async () => ({ complete: true, snapshot: snapshot.value })
    })
  })
}))
vi.mock('./bot-group-delivery', () => ({
  deliverTurn: async (_groups: unknown, _line: unknown, turn: { botName: string }) => {
    delivered.push(turn.botName)
  }
}))
vi.mock('./bot-group-completed-replies', () => ({ completedGroupReplies: async () => new Map() }))
vi.mock('./bot-group-mention-handoffs', async (load) => {
  const actual = await load<typeof MentionHandoffs>()
  return {
    ...actual,
    handOffGroupMentions: async (...args: Parameters<typeof actual.handOffGroupMentions>) => {
      handoffHook.calls += 1
      handoffHook.onCall?.()
      if (handoffHook.failAlways) {
        throw new Error('handoff boom')
      }
      if (handoffHook.failOnce) {
        handoffHook.failOnce = false
        throw new Error('transient handoff failure')
      }
      return actual.handOffGroupMentions(...args)
    }
  }
})

const LEAD_SESSION = 'bot-group-member-lead'
const TESTER_SESSION = 'bot-group-member-tester'

let directory: string
let db: OrchestrationDb

beforeEach(() => {
  delivered.length = 0
  handoffHook.failOnce = false
  handoffHook.failAlways = false
  handoffHook.calls = 0
  handoffHook.onCall = null
  directory = mkdtempSync(join(tmpdir(), 'orca-handoff-retry-'))
  db = new OrchestrationDb(join(directory, 'orchestration.db'))
  groupHandoffBreaker.reset('room-1', 'post-1')
  snapshot.value = {
    items: [
      {
        itemId: 'turn-1',
        revision: 1,
        sequence: 1,
        observedAt: 20,
        body: {
          kind: 'turn',
          turnId: 'native-turn-1',
          state: 'completed',
          userItemId: 'prompt-1',
          startedAt: 5,
          completedAt: 20,
          outcome: 'success'
        }
      },
      {
        itemId: 'prompt-1',
        revision: 1,
        sequence: 2,
        observedAt: 5,
        turnScope: { kind: 'turn', turnItemId: 'turn-1' },
        body: { kind: 'message', role: 'user', blocks: [{ type: 'text', text: 'Ship it' }] }
      },
      {
        itemId: 'reply-1',
        revision: 1,
        sequence: 3,
        observedAt: 20,
        turnScope: { kind: 'turn', turnItemId: 'turn-1' },
        body: {
          kind: 'message',
          role: 'assistant',
          blocks: [{ type: 'text', text: 'Done. @Tester please verify.' }]
        }
      }
    ],
    submissions: [
      { clientMessageId: 'op-1', providerItemId: 'prompt-1', dispatchState: 'accepted' }
    ]
  }
})

afterEach(() => {
  db.close()
  rmSync(directory, { recursive: true, force: true })
})

function openRoom() {
  const bots = [
    { id: 'lead', name: 'Lead', folder: 'lead', avatar: null, agent: 'claude' },
    { id: 'tester', name: 'Tester', folder: 'tester', avatar: null, agent: 'claude' }
  ]
  const ports = {
    getOrchestrationDb: () => db,
    bots: { assertEnabled: () => {}, enabled: () => true, list: () => bots, systemBot: () => null },
    requireStore: () => ({ getSettings: () => ({ disabledTuiAgents: [] }) }),
    notifyBotGroupsChanged: () => {}
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: tests only exercise the runtime ports above.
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
    members: [
      { botId: 'lead', sessionId: LEAD_SESSION },
      { botId: 'tester', sessionId: TESTER_SESSION }
    ],
    replyMode: { kind: 'mentions' }
  })
  groups.store.append({
    id: 'post-1',
    groupId: 'room-1',
    author: { kind: 'owner' },
    text: 'Ship it',
    createdAt: 0,
    turns: [
      {
        operationId: 'op-1',
        botId: 'lead',
        botName: 'Lead',
        avatar: null,
        agent: 'claude',
        sessionId: LEAD_SESSION
      }
    ]
  })
  return { runtime, groups }
}

it('retries a failed mention handoff once from a pending reply intent', async () => {
  const { runtime, groups } = openRoom()
  handoffHook.failOnce = true

  await expect(noteBotGroupMemberReply(runtime, LEAD_SESSION, 'native-turn-1')).rejects.toThrow(
    'transient handoff failure'
  )
  expect(delivered).toEqual([])
  expect(groups.store.pendingReplyIntents(0)).toMatchObject([{ turnId: 'native-turn-1' }])

  await resumeBotGroupReplies(groups, () => true, false)

  expect(delivered).toEqual(['Tester'])
  expect(groups.store.pendingReplyIntents(0)).toEqual([])
  expect(groups.store.message('post-1')?.turns[0]?.handedOff).toEqual(['tester'])
})

it('does not wake again on restart when the turn was already marked handedOff', async () => {
  const { runtime, groups } = openRoom()
  await noteBotGroupMemberReply(runtime, LEAD_SESSION, 'native-turn-1')
  expect(delivered).toEqual(['Tester'])
  expect(groups.store.message('post-1')?.turns[0]?.handedOff).toEqual(['tester'])

  delivered.length = 0
  handoffHook.calls = 0
  groups.store.reserveReplyIntent({
    sessionId: LEAD_SESSION,
    turnId: 'native-turn-1',
    groupId: 'room-1',
    threadId: undefined,
    after: 1,
    reply: groups.store.reserveReplyOrder(),
    endedAt: 20
  })

  await resumeBotGroupReplies(groups, () => true, false)

  expect(delivered).toEqual([])
  expect(handoffHook.calls).toBe(0)
  expect(groups.store.pendingReplyIntents(0)).toEqual([])
})

it('leaves one coded retrying notice without internal error text, and clears it once a later retry succeeds', async () => {
  const { runtime, groups } = openRoom()
  handoffHook.failAlways = true

  await expect(noteBotGroupMemberReply(runtime, LEAD_SESSION, 'native-turn-1')).rejects.toThrow(
    'handoff boom'
  )

  for (let i = 0; i < 2; i += 1) {
    const owner = { live: true }
    handoffHook.onCall = () => {
      owner.live = false
    }
    await resumeBotGroupReplies(groups, () => owner.live, false)
  }

  expect(delivered).toEqual([])
  const notices = groups.store
    .roomMessages('room-1', undefined, 20)
    .filter((line) => line.id === 'handoff-failed:op-1')
  expect(notices).toHaveLength(1)
  expect(notices[0]?.turns[0]?.failure?.code).toBe('groupHandoffRetrying')
  expect(notices[0]?.turns[0]?.error).not.toContain('handoff boom')

  // Later retry succeeds: the failure notice is cleared so it no longer shows as failed.
  handoffHook.failAlways = false
  handoffHook.onCall = null
  await resumeBotGroupReplies(groups, () => true, false)

  expect(delivered).toEqual(['Tester'])
  const cleared = groups.store.message('handoff-failed:op-1')!
  expect(cleared.turns[0]?.error).toBeUndefined()
  expect(cleared.turns[0]?.failure).toBeUndefined()
  expect(canHideQuietBotGroupMessage(cleared)).toBe(true)
  expect(isQuietBotGroupWake(cleared.turns[0]!, cleared.turns[0]!.frozenItems ?? [])).toBe(true)
})

it('delivers a pending reply handoff once after reopening the database before handoff ran', async () => {
  const { groups } = openRoom()
  // Persist the reply intent as if the process stopped after saving the intent and before waking.
  groups.store.reserveReplyIntent({
    sessionId: LEAD_SESSION,
    turnId: 'native-turn-1',
    groupId: 'room-1',
    threadId: undefined,
    after: 1,
    reply: groups.store.reserveReplyOrder(),
    endedAt: 20
  })
  db.close()

  db = new OrchestrationDb(join(directory, 'orchestration.db'))
  const bots = [
    { id: 'lead', name: 'Lead', folder: 'lead', avatar: null, agent: 'claude' },
    { id: 'tester', name: 'Tester', folder: 'tester', avatar: null, agent: 'claude' }
  ]
  const reopenedPorts = {
    getOrchestrationDb: () => db,
    bots: { assertEnabled: () => {}, enabled: () => true, list: () => bots, systemBot: () => null },
    requireStore: () => ({ getSettings: () => ({ disabledTuiAgents: [] }) }),
    notifyBotGroupsChanged: () => {}
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: tests only exercise the runtime ports below.
  const reopened = runtimeBotGroups(reopenedPorts as unknown as OrcaRuntimeService)
  await resumeBotGroupReplies(reopened, () => true, false)
  await resumeBotGroupReplies(reopened, () => true, false)

  expect(delivered).toEqual(['Tester'])
  expect(reopened.store.pendingReplyIntents(0)).toEqual([])
  expect(reopened.store.message('post-1')?.turns[0]?.handedOff).toEqual(['tester'])
})
