import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { BotItemsStore } from './bot-items-store'
import { groupHandoffBreaker } from './bot-group-handoff-breaker'
import { handOffGroupMentions } from './bot-group-mention-handoffs'
import * as turnReservation from './bot-group-turn-reservation'
import { runtimeBotGroups } from './bot-group-runtime'
import { addItem } from '../runtime/rpc/methods/bots-items-add'
import { BOT_ITEMS_REASSIGN_METHODS } from '../runtime/rpc/methods/bots-items-reassign-methods'
import { commentAsMaker } from '../runtime/rpc/methods/bots-items-maker-comment'
import { setStructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-registry'
import type { StructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-host'
import { agentSessionConversationView } from '../../shared/agent-session/lifecycle/leases/agent-session-conversation-view'
import {
  agentSessionLeaseFixture,
  agentSessionRecordFixture
} from '../../shared/agent-session/lifecycle/records/agent-session-record.test-fixture'
import { folderWorkspaceKey } from '../../shared/workspace/identity/workspace-scope'
import type * as BotsChats from '../runtime/rpc/methods/bots-chats'
import type * as RecipientRouting from '../runtime/rpc/methods/orchestration/messaging/recipient-routing'
import { createOrchestrationRpcHarness } from '../runtime/rpc/methods/orchestration/rpc-test-harness'
import { runningTurnItems } from '../runtime/rpc/methods/orchestration/federation/sending-bot-turn.test-fixture'
import {
  caller,
  journals,
  memoryBotItemsRemote,
  sessionsOf
} from '../runtime/rpc/methods/orchestration/messaging/bot-recipient.test-fixture'
import { makeTestBot } from './bot.test-fixture'
import type { BotGroupTurn } from '../../shared/bots/bot-group'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'

const LEAD_A1 = 'bot-group-member-lead-a1'
const TESTER_A1 = 'bot-group-member-tester-a1'

const delivered = vi.hoisted((): { lineId: string; botName: string; opId: string }[] => [])
const acceptedSends = vi.hoisted(() => new Map<string, { clientMessageId: string }>())

vi.mock('./bot-group-delivery', () => ({
  deliverTurn: async (
    _groups: unknown,
    line: { id: string },
    turn: { botName: string; operationId: string }
  ) => {
    delivered.push({ lineId: line.id, botName: turn.botName, opId: turn.operationId })
  }
}))
vi.mock('./bot-group-completed-replies', () => ({ completedGroupReplies: async () => new Map() }))
vi.mock('../runtime/rpc/methods/bots-chats', async (original) => ({
  ...(await original<typeof BotsChats>()),
  botChatTakingMail: async (_runtime: unknown, _bot: unknown, id: string) => ({
    title: null,
    sessionId: id
  })
}))
vi.mock(
  './bot-session-tabs',
  async () =>
    (await import('../runtime/rpc/methods/orchestration/messaging/bot-recipient.test-fixture'))
      .botSessionTabsMock
)
vi.mock('./bot-chat-session', async () => {
  const fixture =
    await import('../runtime/rpc/methods/orchestration/messaging/bot-recipient.test-fixture')
  const { latestStructuredAgentSessionUserItem } =
    await import('../../shared/agent-session/requests/structured-agent-session-latest-request')
  return {
    ...fixture.botChatSessionMock,
    requireStructuredHost: async () => ({
      journalReads: async (sessionId: string) => {
        const items = journals[sessionId] ?? []
        return {
          operationWindow: async () => ({ complete: true, snapshot: { items, submissions: [] } }),
          promptItem: async (end: 'first' | 'last') =>
            latestStructuredAgentSessionUserItem(end === 'first' ? items.toReversed() : items),
          acceptedSendOfRow: async (rowId: string) => acceptedSends.get(rowId) ?? null
        }
      },
      setUserConversationName: fixture.setUserConversationName
    })
  }
})
vi.mock(
  './bot-chat-mail-hold',
  async () =>
    (await import('../runtime/rpc/methods/orchestration/messaging/bot-recipient.test-fixture'))
      .botChatMailHoldMock
)
vi.mock(
  './bot-chat-status-line',
  async () =>
    (await import('../runtime/rpc/methods/orchestration/messaging/bot-recipient.test-fixture'))
      .botChatStatusLineMock
)
vi.mock('../runtime/rpc/methods/orchestration/messaging/recipient-routing', async (original) =>
  (
    await import('../runtime/rpc/methods/orchestration/messaging/bot-recipient.test-fixture')
  ).recipientRoutingMock(await original<typeof RecipientRouting>())
)

const SIX_FIELD_HANDOFF = [
  '@Tester 请接手验收。',
  '- 目标：验证评论两条待办后的正式交接不会被吞掉。',
  '- 已完成：实现并提交修复。',
  '- 变更文件：src/main/bots/bot-group-mention-handoffs.ts',
  '- 待接力事项：跑复现测试并验收。',
  '- 约束与边界：不改 stored mailed 格式。',
  '- 验收标准：对方被叫醒一次并收到完整 6 字段交接。'
].join('\n')

const harness = createOrchestrationRpcHarness()
let items: BotItemsStore
let savedSessions: Record<string, string[]>

beforeEach(() => {
  delivered.length = 0
  acceptedSends.clear()
  groupHandoffBreaker.reset('room-1', 'post-1')
  savedSessions = { ...sessionsOf }
  items = BotItemsStore.open(':memory:')
})

afterEach(() => {
  for (const key of Object.keys(sessionsOf)) {
    delete sessionsOf[key]
  }
  Object.assign(sessionsOf, savedSessions)
  for (const key of Object.keys(journals)) {
    delete journals[key]
  }
  items.dispose()
  setStructuredAgentSessionHost(null)
  vi.restoreAllMocks()
  harness.cleanup()
})

function setupRoom() {
  const { db, runtime } = harness.setup(false)
  const bots = [
    makeTestBot({ id: 'lead', name: '技术经理', agent: 'claude' }),
    makeTestBot({ id: 'tester', name: 'Tester', agent: 'claude' })
  ]
  vi.spyOn(runtime.bots, 'list').mockImplementation(() => bots)
  vi.spyOn(runtime.bots, 'enabled').mockReturnValue(true)
  vi.spyOn(runtime, 'ensureStructuredAgentSessionHost').mockResolvedValue(undefined)
  vi.spyOn(runtime, 'listAutomationRuns').mockReturnValue([])
  vi.spyOn(runtime, 'notifyMessageArrived').mockImplementation(() => {})
  const storeStub = { getSettings: () => ({ disabledTuiAgents: [] }) }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: test stub only supplies disabledTuiAgents for agent-enabled checks.
  const typedStoreStub = storeStub as unknown as ReturnType<OrcaRuntimeService['requireStore']>
  vi.spyOn(runtime, 'requireStore').mockReturnValue(typedStoreStub)
  vi.spyOn(runtime.botItems, 'store').mockReturnValue(memoryBotItemsRemote(items))
  vi.spyOn(runtime.botItems, 'sendOwedMail').mockResolvedValue(undefined)
  vi.spyOn(runtime.botItems, 'changed').mockImplementation(() => {})
  vi.spyOn(runtime.botItems, 'chatRootOf').mockImplementation((id) => id)
  vi.spyOn(runtime.botItems, 'chatTitleOf').mockReturnValue(null)
  vi.spyOn(runtime.botItems, 'chatSource').mockReturnValue({ kind: 'thread', title: null })
  vi.spyOn(runtime.botItems, 'views').mockImplementation(async (rows) => {
    const viewRows = rows.map((item) => ({
      uid: item.uid,
      number: item.number,
      owner: {
        botId: item.ownerBotId,
        name: bots.find((bot) => bot.id === item.ownerBotId)?.name ?? item.ownerBotId
      },
      assignee: {
        kind: 'bot' as const,
        botId: item.ownerBotId,
        name: bots.find((bot) => bot.id === item.ownerBotId)?.name ?? item.ownerBotId
      },
      chatId: item.chatId,
      source: item.source,
      title: item.title,
      status: item.status,
      links: [],
      version: item.version,
      createdAt: item.createdAt,
      updatedAt: item.updatedAt
    }))
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: test only reads item views returned by RPC handlers.
    return viewRows as unknown as Awaited<ReturnType<typeof runtime.botItems.views>>
  })
  const leadSaved = agentSessionRecordFixture(agentSessionLeaseFixture({ sessionId: LEAD_A1 }))
  const leadRecord = {
    ...leadSaved,
    conversationName: '交接不再被吞掉',
    location: {
      ...leadSaved.location,
      workspaceId: folderWorkspaceKey(bots[0]!.folderWorkspaceId)
    }
  }
  const testerSaved = agentSessionRecordFixture(agentSessionLeaseFixture({ sessionId: TESTER_A1 }))
  const testerRecord = {
    ...testerSaved,
    conversationName: '交接不再被吞掉',
    location: {
      ...testerSaved.location,
      workspaceId: folderWorkspaceKey(bots[1]!.folderWorkspaceId)
    }
  }
  const records = new Map([
    [LEAD_A1, { record: leadRecord, view: agentSessionConversationView(leadRecord) }],
    [TESTER_A1, { record: testerRecord, view: agentSessionConversationView(testerRecord) }]
  ])
  const host = {
    deps: {
      store: {
        getRecord: (id: string) => records.get(id)?.record ?? null,
        getConversation: (id: string) => records.get(id)?.view ?? null,
        listConversations: () => [...records.values()].map((entry) => entry.view),
        isSessionTabVisible: () => true
      }
    },
    currentWork: async () => ({
      activeTurn: () => ({ item: { itemId: 't1' } })
    }),
    journalReads: async () => ({
      operationWindow: async () => ({
        complete: true,
        snapshot: {
          items: journals[LEAD_A1] ?? [],
          submissions: [
            {
              clientMessageId: 'op-lead-1',
              providerItemId: 'u1',
              dispatchState: 'accepted'
            }
          ]
        }
      }),
      acceptedSendOfRow: async (rowId: string) => acceptedSends.get(rowId) ?? null
    })
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: minimal host surface for itemsWriter and liveGroupOperation.
  setStructuredAgentSessionHost(host as unknown as StructuredAgentSessionHost)
  const seam = {
    replyTarget: () => null,
    conversationTurn: () => false
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: mail path only reads replyTarget and conversationTurn.
  const seamStub = seam as unknown as ReturnType<OrcaRuntimeService['getExternalConversationSeam']>
  vi.spyOn(runtime, 'getExternalConversationSeam').mockReturnValue(seamStub)
  sessionsOf.lead = [LEAD_A1]
  sessionsOf.tester = [TESTER_A1]

  const groups = runtimeBotGroups(runtime)
  groups.store.put({
    id: 'room-1',
    name: '交接不再被吞掉',
    hostId: 'local',
    revision: 1,
    folder: '/work/room',
    folderWorkspaceId: 'folder:room',
    createdAt: 0,
    members: [
      { botId: 'lead', sessionId: LEAD_A1 },
      { botId: 'tester', sessionId: TESTER_A1 }
    ],
    replyMode: { kind: 'mentions' }
  })
  const leadTurn: BotGroupTurn = {
    operationId: 'op-lead-1',
    botId: 'lead',
    botName: '技术经理',
    avatar: null,
    agent: 'claude',
    sessionId: LEAD_A1
  }
  const post = groups.store.append({
    id: 'post-1',
    groupId: 'room-1',
    author: { kind: 'owner' },
    text: '请完成并交接验收',
    createdAt: 0,
    turns: [leadTurn]
  })
  journals[LEAD_A1] = runningTurnItems({
    kind: 'message',
    role: 'user',
    blocks: [{ type: 'text', text: '请完成并交接验收' }]
  })
  acceptedSends.set('u1', { clientMessageId: 'op-lead-1' })

  const writer = {
    bot: bots[0]!,
    actor: { kind: 'bot' as const, botId: 'lead', chatId: LEAD_A1 },
    sessionId: LEAD_A1,
    source: { kind: 'thread' as const, title: null },
    actsForAccounts: null
  }
  const addTesterItem = (title: string) =>
    items.add(
      {
        ownerBotId: 'tester',
        chatId: TESTER_A1,
        source: { kind: 'thread', title: null },
        title,
        status: 'planned',
        links: [],
        madeBy: { botId: 'lead', chatId: LEAD_A1 }
      },
      writer.actor
    )
  return { db, runtime, groups, bots, post, leadTurn, writer, addTesterItem }
}

it('still wakes the mentioned member with the full 6-field handoff after commenting on two of its items', async () => {
  const { runtime, groups, post, leadTurn, writer, addTesterItem } = setupRoom()
  const item1 = addTesterItem('验收项一')
  const item2 = addTesterItem('验收项二')

  await commentAsMaker(
    { runtime, orchestrationCaller: caller(LEAD_A1) },
    writer,
    items.get(item1.uid)!,
    '第一条进度评论'
  )
  await commentAsMaker(
    { runtime, orchestrationCaller: caller(LEAD_A1) },
    writer,
    items.get(item2.uid)!,
    '第二条进度评论'
  )

  await handOffGroupMentions(groups, post, leadTurn, {
    full: SIX_FIELD_HANDOFF,
    saved: SIX_FIELD_HANDOFF
  })

  expect(delivered).toHaveLength(1)
  expect(delivered[0]?.botName).toBe('Tester')
  const context = groups.store.pendingContext(delivered[0]!.opId)
  for (const field of ['目标', '已完成', '变更文件', '待接力事项', '约束与边界', '验收标准']) {
    expect(context).toContain(field)
  }
})

it('does not wake a second time when the same turn sends a handoff request after a comment', async () => {
  const { runtime, groups, post, leadTurn, writer, addTesterItem } = setupRoom()
  const item1 = addTesterItem('验收项一')

  await commentAsMaker(
    { runtime, orchestrationCaller: caller(LEAD_A1) },
    writer,
    items.get(item1.uid)!,
    '先补一条进度评论'
  )
  await harness.call(
    'orchestration.send',
    {
      from: `orca_session_id:${LEAD_A1}`,
      to: 'bot:Tester',
      type: 'handoff',
      subject: '请接手验收',
      body: '请验收 item 1'
    },
    { runtime, orchestrationCaller: caller(LEAD_A1) }
  )

  await handOffGroupMentions(groups, post, leadTurn, {
    full: SIX_FIELD_HANDOFF,
    saved: SIX_FIELD_HANDOFF
  })

  expect(groups.store.operationMessage(leadTurn.operationId)?.turns[0]?.mailed).toEqual(['tester'])
  expect(delivered).toEqual([])
})

it('does not wake a second time when the same turn adds an item with wake and then mentions the assignee', async () => {
  const { runtime, groups, post, leadTurn } = setupRoom()
  await addItem(
    {
      forBot: 'Tester',
      title: '需要立即接手的待办',
      description: '请处理',
      doneMeans: '完成',
      callerSessionId: LEAD_A1
    },
    { runtime, orchestrationCaller: caller(LEAD_A1) }
  )

  await handOffGroupMentions(groups, post, leadTurn, {
    full: SIX_FIELD_HANDOFF,
    saved: SIX_FIELD_HANDOFF
  })

  expect(groups.store.operationMessage(leadTurn.operationId)?.turns[0]?.mailed).toEqual(['tester'])
  expect(delivered).toEqual([])
})

it('still wakes once on @mention when the same turn adds a planned item with noWake', async () => {
  const { runtime, groups, post, leadTurn } = setupRoom()
  await addItem(
    {
      forBot: 'Tester',
      title: '计划项',
      description: '先列入计划',
      doneMeans: '完成',
      noWake: true,
      callerSessionId: LEAD_A1
    },
    { runtime, orchestrationCaller: caller(LEAD_A1) }
  )

  await handOffGroupMentions(groups, post, leadTurn, {
    full: SIX_FIELD_HANDOFF,
    saved: SIX_FIELD_HANDOFF
  })

  expect(groups.store.operationMessage(leadTurn.operationId)?.turns[0]?.mailed).toBeUndefined()
  expect(delivered).toHaveLength(1)
  expect(delivered[0]?.botName).toBe('Tester')
})

it('does not wake a second time when the same turn reassigns an item to a room member and then mentions it', async () => {
  const { runtime, groups, post, leadTurn, writer } = setupRoom()
  const leadItem = items.add(
    {
      ownerBotId: 'lead',
      chatId: LEAD_A1,
      source: { kind: 'thread', title: null },
      title: '待转交的待办',
      status: 'planned',
      links: []
    },
    writer.actor
  )
  const reassign = BOT_ITEMS_REASSIGN_METHODS.find((m) => m.name === 'bots.items.reassign')!

  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: test calls the real RPC handler directly with its typed params.
  const callReassign = reassign.handler as (
    params: Record<string, unknown>,
    context: unknown
  ) => Promise<unknown>
  await callReassign(
    {
      item: String(items.get(leadItem.uid)!.number),
      to: 'bot:Tester',
      sessionId: LEAD_A1
    },
    { runtime, orchestrationCaller: caller(LEAD_A1) }
  )

  await handOffGroupMentions(groups, post, leadTurn, {
    full: SIX_FIELD_HANDOFF,
    saved: SIX_FIELD_HANDOFF
  })

  expect(groups.store.operationMessage(leadTurn.operationId)?.turns[0]?.mailed).toEqual(['tester'])
  expect(delivered).toEqual([])
})

it('leaves one groupBotPausedNotStarted notice and does not wake a paused mentioned member, even on replay', async () => {
  const { groups, post, leadTurn, bots } = setupRoom()
  bots[1] = { ...bots[1]!, paused: true }
  const notify = vi.spyOn(groups, 'changed')

  await handOffGroupMentions(groups, post, leadTurn, {
    full: SIX_FIELD_HANDOFF,
    saved: SIX_FIELD_HANDOFF
  })
  await handOffGroupMentions(groups, post, leadTurn, {
    full: SIX_FIELD_HANDOFF,
    saved: SIX_FIELD_HANDOFF
  })

  expect(delivered).toEqual([])
  expect(notify).toHaveBeenCalledTimes(1)
  const notices = groups.store
    .roomMessages('room-1', undefined, 20)
    .filter((line) => line.id === `handoff:${leadTurn.operationId}:tester`)
  expect(notices).toHaveLength(1)
  expect(notices[0]?.turns[0]?.failure?.code).toBe('groupBotPausedNotStarted')
})

it('leaves a notice when reserveHandoff returns fewer turns than the allowed mentions', async () => {
  const { groups, post, leadTurn } = setupRoom()
  vi.spyOn(turnReservation, 'reserveGroupTurns').mockResolvedValueOnce({
    turns: [],
    contexts: new Map(),
    history: [],
    completed: new Map()
  })

  await handOffGroupMentions(groups, post, leadTurn, {
    full: SIX_FIELD_HANDOFF,
    saved: SIX_FIELD_HANDOFF
  })

  expect(delivered).toEqual([])
  const notice = groups.store.message(`handoff:${leadTurn.operationId}:tester`)
  expect(notice?.turns[0]?.failure?.code).toBe('groupTurnInactive')
})

it('does not add a notice when the owner stopped the mentioned member', async () => {
  const { groups, post, leadTurn } = setupRoom()
  const room = groups.store.room('room-1', undefined)
  groups.store.put({
    ...room,
    members: room.members.map((member) =>
      member.botId === 'tester' ? { ...member, stoppedThroughSequence: post.sequence } : member
    )
  })

  await handOffGroupMentions(groups, post, leadTurn, {
    full: SIX_FIELD_HANDOFF,
    saved: SIX_FIELD_HANDOFF
  })

  expect(delivered).toEqual([])
  expect(groups.store.message(`handoff:${leadTurn.operationId}:tester`)).toBeNull()
})
