import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { agentSessionConversationView } from '../../shared/agent-session/lifecycle/leases/agent-session-conversation-view'
import type { Bot } from '../../shared/bot-types'
import { makeTestBot } from '../../shared/bots/bot.test-fixture'
import { folderWorkspaceKey } from '../../shared/workspace/identity/workspace-scope'
import { setStructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-registry'
import type { StructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-host'
import { agentSessionRecordFixture } from '../native-chat/testing/agent-session-record-test-fixture'
import { OrchestrationDb } from '../runtime/orchestration/db/orchestration-db'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { botItemMailId, sendBotItemMail } from '../runtime/rpc/methods/bots-items-mail'
import { settleMemberAgents } from './bot-group-member-agent'
import { mergeQuestion, readMergeAnswer } from './bot-group-merge-question'
import { runtimeBotGroups } from './bot-group-runtime'
import { BotItemsStore } from './bot-items-store'
import type * as BotMailChat from './bot-mail-chat'

const sessionCounter = vi.hoisted(() => ({ n: 0 }))
const sessionProviders = vi.hoisted(() => new Map<string, 'claude' | 'codex'>())
const awaitingSessions = vi.hoisted(() => new Set<string>())
const startedBotAgents = vi.hoisted(() => new Map<string, 'claude' | 'codex'>())

vi.mock('./bot-chat-session', () => ({
  startBotSession: async (_runtime: unknown, bot: Bot) => {
    sessionCounter.n += 1
    const id = `bot-group-member-next-${sessionCounter.n}`
    sessionProviders.set(id, bot.agent)
    startedBotAgents.set(id, bot.agent)
    return id
  },
  requireStructuredHost: async () => ({
    journalReads: async () => ({
      operationWindow: async () => ({ snapshot: { items: [], submissions: [] } })
    })
  })
}))

vi.mock('./bot-mail-chat', async (importOriginal) => {
  const actual = await importOriginal<typeof BotMailChat>()
  return {
    ...actual,
    closeMemberChat: async () => {}
  }
})

vi.mock('./bot-group-member-chat-names', () => ({
  nameBotGroupMemberChats: async () => {}
}))

describe('settleMemberAgents item and question handover', () => {
  const dirs: string[] = []
  const closers: (() => void)[] = []

  afterEach(() => {
    sessionCounter.n = 0
    sessionProviders.clear()
    awaitingSessions.clear()
    startedBotAgents.clear()
    setStructuredAgentSessionHost(null)
    closers.splice(0).forEach((close) => close())
    dirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true }))
  })

  function setup() {
    const dir = mkdtempSync(join(tmpdir(), 'orca-member-agent-'))
    dirs.push(dir)
    const orchDb = new OrchestrationDb(join(dir, 'orchestration.db'))
    const itemsStore = BotItemsStore.open(join(dir, 'bot-items.sqlite'))
    closers.push(() => {
      itemsStore.dispose()
      orchDb.close()
    })

    const botA = makeTestBot({
      id: 'bot-a',
      name: 'Backend',
      folder: 'bot-a',
      folderWorkspaceId: 'folder:bot-a',
      agent: 'codex',
      chatSessionId: 'home-a'
    })
    const botB = makeTestBot({
      id: 'bot-b',
      name: 'Frontend',
      folder: 'bot-b',
      folderWorkspaceId: 'folder:bot-b',
      agent: 'claude',
      chatSessionId: 'home-b'
    })

    const mainA = 'bot-group-member-a-1'
    const mainB = 'bot-group-member-b-1'
    const threadA = 'bot-group-member-ta-1'
    const otherGroupA = 'bot-group-member-other-a-1'
    sessionProviders.set(mainA, 'claude')
    sessionProviders.set(mainB, 'claude')
    sessionProviders.set(threadA, 'claude')
    sessionProviders.set(otherGroupA, 'claude')
    sessionProviders.set('home-a', 'codex')

    const makeRecord = (sessionId: string) => {
      const provider = sessionProviders.get(sessionId) ?? 'codex'
      const record = agentSessionRecordFixture({
        sessionId,
        provider,
        conversationName: sessionId,
        location: { workspaceId: folderWorkspaceKey(botA.folderWorkspaceId) }
      })
      return { record, view: agentSessionConversationView(record) }
    }

    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: minimal host surface for settleMemberAgents and sendBotItemMail.
    setStructuredAgentSessionHost({
      deps: {
        store: {
          getRecord: (id: string) => (sessionProviders.has(id) ? makeRecord(id).record : null),
          getConversation: (id: string) => (sessionProviders.has(id) ? makeRecord(id).view : null),
          listConversations: () => [...sessionProviders.keys()].map((id) => makeRecord(id).view),
          isSessionTabVisible: () => true
        }
      },
      publishedWork: () => ({ working: false, actionablePrompts: [] }),
      publishBackgroundTasks: () => {},
      readStatusSummary: (sessionId: string) => ({
        awaitsAnswer: awaitingSessions.has(sessionId)
      })
    } as unknown as StructuredAgentSessionHost)

    const changed = vi.fn()
    const woke: string[] = []
    let failMoveOnce = false
    const existingStore = vi.fn(async () => ({
      ...itemsStore,
      moveOpenChats: (botId: string, from: readonly string[], to: string) => {
        if (failMoveOnce) {
          failMoveOnce = false
          throw new Error('simulated sqlite lock')
        }
        return itemsStore.moveOpenChats(botId, from, to)
      }
    }))

    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: minimal runtime surface for group member replacement and item mail.
    const runtime = {
      ensureStructuredAgentSessionHost: async () => {},
      getOrchestrationDb: () => orchDb,
      requireStore: () => ({ getSettings: () => ({ disabledTuiAgents: [] }) }),
      bots: { enabled: () => true, list: () => [botA, botB] },
      lookAround: { botOfLook: () => null, botOfTidyUp: () => null },
      listAutomations: () => [],
      notifyBotGroupsChanged: () => {},
      notifyMessageArrived: (to: string) => woke.push(to),
      botItems: {
        openedStore: () => itemsStore,
        existingStore,
        chatRootOf: (id: string) => id,
        chatSource: () => ({ kind: 'chat' as const, title: 'Room' }),
        owningChat: ({ chatId }: { chatId: string }) => ({
          id: chatId,
          kind: 'chat' as const,
          title: 'Room'
        }),
        changed,
        views: async () => []
      }
    } as unknown as OrcaRuntimeService

    const groups = runtimeBotGroups(runtime)
    groups.store.put({
      id: 'room-1',
      name: 'Room',
      hostId: 'local',
      revision: 1,
      folder: '/work/room',
      folderWorkspaceId: 'folder:room',
      createdAt: 0,
      members: [
        { botId: botA.id, sessionId: mainA },
        { botId: botB.id, sessionId: mainB }
      ],
      threads: [
        {
          id: 'thread-1',
          name: 'Thread 1',
          createdAt: 0,
          members: [{ botId: botA.id, sessionId: threadA }]
        }
      ],
      replyMode: { kind: 'mentions' }
    })

    return {
      runtime,
      groups,
      itemsStore,
      orchDb,
      botA,
      botB,
      mainA,
      mainB,
      threadA,
      otherGroupA,
      changed,
      woke,
      existingStore,
      failNextMove: () => {
        failMoveOnce = true
      }
    }
  }

  it('skips querying the items store when no room has formerSessionIds', async () => {
    const { groups, botA, mainA, existingStore } = setup()
    botA.agent = 'claude'
    sessionProviders.set(mainA, 'claude')
    sessionProviders.set('bot-group-member-ta-1', 'claude')

    await settleMemberAgents(groups, 'room-1', [botA.id])
    expect(existingStore).not.toHaveBeenCalled()
  })

  it('moves open items per room/thread on switch, keeps closed and unrelated items untouched, and retries after failure', async () => {
    const {
      groups,
      itemsStore,
      botA,
      botB,
      mainA,
      mainB,
      threadA,
      otherGroupA,
      changed,
      failNextMove
    } = setup()
    const actorMainA = { kind: 'bot' as const, botId: botA.id, chatId: mainA }
    const actorMainB = { kind: 'bot' as const, botId: botB.id, chatId: mainB }
    const actorThreadA = { kind: 'bot' as const, botId: botA.id, chatId: threadA }
    const actorOtherA = { kind: 'bot' as const, botId: botA.id, chatId: otherGroupA }
    const actorHomeA = { kind: 'bot' as const, botId: botA.id, chatId: 'home-a' }

    const openMain = itemsStore.add(
      {
        ownerBotId: botA.id,
        chatId: mainA,
        source: { kind: 'chat', title: 'Room' },
        title: 'Open main item',
        status: 'working',
        links: [{ kind: 'url', ref: 'https://example.com/1' }]
      },
      actorMainA,
      100
    ).uid
    const doneMain = itemsStore.add(
      {
        ownerBotId: botA.id,
        chatId: mainA,
        source: { kind: 'chat', title: 'Room' },
        title: 'Done main item',
        status: 'working',
        links: []
      },
      actorMainA,
      110
    ).uid
    itemsStore.close(doneMain, 'done', 'finished', actorMainA, undefined, 120)

    const openThread = itemsStore.add(
      {
        ownerBotId: botA.id,
        chatId: threadA,
        source: { kind: 'chat', title: 'Thread 1' },
        title: 'Open thread item',
        status: 'planned',
        links: []
      },
      actorThreadA,
      130
    ).uid
    const openB = itemsStore.add(
      {
        ownerBotId: botB.id,
        chatId: mainB,
        source: { kind: 'chat', title: 'Room' },
        title: 'Other bot item',
        status: 'working',
        links: []
      },
      actorMainB,
      140
    ).uid
    const openOtherRoom = itemsStore.add(
      {
        ownerBotId: botA.id,
        chatId: otherGroupA,
        source: { kind: 'chat', title: 'Other Room' },
        title: 'Other room item',
        status: 'working',
        links: []
      },
      actorOtherA,
      150
    ).uid
    const openHome = itemsStore.add(
      {
        ownerBotId: botA.id,
        chatId: 'home-a',
        source: { kind: 'home', title: 'Home Chat' },
        title: 'Home item',
        status: 'working',
        links: []
      },
      actorHomeA,
      160
    ).uid

    const beforeVersion = itemsStore.get(openMain)!.version
    const beforeNumber = itemsStore.get(openMain)!.number
    const beforeEvents = itemsStore.events(openMain, 0, 20).length

    failNextMove()
    const afterFirst = await settleMemberAgents(groups, 'room-1', [botA.id])
    const newMain1 = afterFirst.members.find((m) => m.botId === botA.id)!.sessionId
    const newThread1 = afterFirst.threads![0]!.members.find((m) => m.botId === botA.id)!.sessionId
    // First move failed: item is still stranded on mainA until the next settle retries.
    expect(itemsStore.get(openMain)!.chatId).toBe(mainA)

    await settleMemberAgents(groups, 'room-1', [botA.id])
    expect(itemsStore.get(openMain)).toMatchObject({
      chatId: newMain1,
      status: 'working',
      number: beforeNumber,
      version: beforeVersion
    })
    expect(itemsStore.events(openMain, 0, 20)).toHaveLength(beforeEvents)
    expect(itemsStore.links(openMain)).toEqual([
      expect.objectContaining({ kind: 'url', ref: 'https://example.com/1' })
    ])
    expect(itemsStore.owedMail(0).mails).toEqual([])
    expect(itemsStore.get(doneMain)!.chatId).toBe(mainA)
    expect(itemsStore.get(openThread)!.chatId).toBe(newThread1)
    expect(itemsStore.get(openB)!.chatId).toBe(mainB)
    expect(itemsStore.get(openOtherRoom)!.chatId).toBe(otherGroupA)
    expect(itemsStore.get(openHome)!.chatId).toBe('home-a')
    expect(changed).toHaveBeenCalled()

    // Switching a second time moves open items cleanly again.
    botA.agent = 'claude'
    const afterSecond = await settleMemberAgents(groups, 'room-1', [botA.id])
    const newMain2 = afterSecond.members.find((m) => m.botId === botA.id)!.sessionId
    expect(newMain2).not.toBe(newMain1)
    expect(itemsStore.get(openMain)!.chatId).toBe(newMain2)
    expect(itemsStore.get(doneMain)!.chatId).toBe(mainA)
  })

  it('delivers owner answers once to the new chat whether answered after switch or owed before switch, and keeps merge answers readable', async () => {
    const { runtime, groups, itemsStore, orchDb, botA, mainA, woke } = setup()
    const actorMainA = { kind: 'bot' as const, botId: botA.id, chatId: mainA }

    const askAfter = itemsStore.add(
      {
        ownerBotId: botA.id,
        chatId: mainA,
        source: { kind: 'chat', title: 'Room' },
        title: 'Ask then switch then answer',
        status: 'working',
        links: []
      },
      actorMainA,
      100
    ).uid
    itemsStore.set(
      askAfter,
      {
        status: 'needs_you',
        ask: mergeQuestion('merge', { target: 'main', commits: 1, chinese: true })
      },
      actorMainA,
      110
    )
    const qAfter = itemsStore.get(askAfter)!.questionEvent!

    const askBefore = itemsStore.add(
      {
        ownerBotId: botA.id,
        chatId: mainA,
        source: { kind: 'chat', title: 'Room' },
        title: 'Ask then answer then switch then mail',
        status: 'working',
        links: []
      },
      actorMainA,
      120
    ).uid
    itemsStore.set(askBefore, { status: 'needs_you', comment: 'Need choice?' }, actorMainA, 130)
    const qBefore = itemsStore.get(askBefore)!.questionEvent!
    itemsStore.ownerComment(askBefore, 'Go ahead', { kind: 'owner' }, [], 140, undefined, qBefore)

    // Switch engine while askAfter is open and askBefore's answer mail is still owed.
    const after = await settleMemberAgents(groups, 'room-1', [botA.id])
    const newMain = after.members.find((m) => m.botId === botA.id)!.sessionId
    expect(itemsStore.get(askAfter)).toMatchObject({
      chatId: newMain,
      status: 'needs_you',
      questionEvent: qAfter
    })

    // Answer askAfter after switch; readMergeAnswer still recognizes the yes.
    itemsStore.ownerComment(askAfter, '合并', { kind: 'owner' }, [], 150, undefined, qAfter)
    expect(readMergeAnswer(itemsStore.events(askAfter, qAfter - 1, 20), qAfter)).toEqual({
      state: 'yes'
    })

    const { mails } = itemsStore.owedMail(0)
    expect(mails).toHaveLength(2)
    for (const mail of mails) {
      expect(await sendBotItemMail(runtime, mail)).toBe(true)
      itemsStore.markMailSent(mail.changes.map(({ event }) => event.id))
      expect(orchDb.getMessageById(botItemMailId(mail.id))?.to_handle).toBe(
        `orca_session_id:${newMain}`
      )
    }
    expect(woke).toEqual([`orca_session_id:${newMain}`, `orca_session_id:${newMain}`])
  })

  it('waits to replace a member session while an in-chat async question awaits an answer', async () => {
    const { groups, botA, mainA } = setup()
    awaitingSessions.add(mainA)

    const held = await settleMemberAgents(groups, 'room-1', [botA.id])
    expect(held.members.find((m) => m.botId === botA.id)!.sessionId).toBe(mainA)

    awaitingSessions.delete(mainA)
    const moved = await settleMemberAgents(groups, 'room-1', [botA.id])
    expect(moved.members.find((m) => m.botId === botA.id)!.sessionId).not.toBe(mainA)
  })
})
