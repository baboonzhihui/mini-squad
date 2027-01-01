import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { agentSessionConversationView } from '../../shared/agent-session/lifecycle/leases/agent-session-conversation-view'
import { makeTestBot } from '../../shared/bots/bot.test-fixture'
import { folderWorkspaceKey } from '../../shared/workspace/identity/workspace-scope'
import { setStructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-registry'
import type { StructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-host'
import { agentSessionRecordFixture } from '../native-chat/testing/agent-session-record-test-fixture'
import { OrchestrationDb } from '../runtime/orchestration/db/orchestration-db'
import { BOT_ITEMS_METHODS } from '../runtime/rpc/methods/bots-items'
import { botItemGroupAuthority } from './bot-group-room-chat'
import { runtimeBotGroups } from './bot-group-runtime'
import { BotItemsStore } from './bot-items-store'

const BACKEND_MAIN = 'bot-group-member-11111111-1111-4111-8111-111111111111'
const FRONTEND_MAIN = 'bot-group-member-22222222-2222-4222-8222-222222222222'
const LEAD_MAIN = 'bot-group-member-33333333-3333-4333-8333-333333333333'
const BACKEND_THREAD = 'bot-group-member-44444444-4444-4444-8444-444444444444'
const FRONTEND_THREAD = 'bot-group-member-55555555-5555-4555-8555-555555555555'
const BACKEND_FORMER = 'bot-group-member-66666666-6666-4666-8666-666666666666'
const FRONTEND_FORMER = 'bot-group-member-66666666-6666-4666-8666-666666666667'
const OTHER_LEAD_MAIN = 'bot-group-member-77777777-7777-4777-8777-777777777777'
const OUTSIDER_HOME = '88888888-8888-4888-8888-888888888888'
const BACKEND_HOME = '99999999-9999-4999-8999-999999999999'

describe('group item handover and lead permissions', () => {
  const dirs: string[] = []
  const closers: (() => void)[] = []

  afterEach(() => {
    setStructuredAgentSessionHost(null)
    closers.splice(0).forEach((close) => close())
    dirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true }))
  })

  function setup() {
    const dir = mkdtempSync(join(tmpdir(), 'orca-group-item-auth-'))
    dirs.push(dir)
    const orchDb = new OrchestrationDb(join(dir, 'orchestration.db'))
    const store = BotItemsStore.open(join(dir, 'bot-items.sqlite'))
    closers.push(() => {
      store.dispose()
      orchDb.close()
    })

    const backend = makeTestBot({
      id: 'bot-backend',
      name: 'Backend',
      handle: 'backend',
      templateId: 'squad-backend',
      folder: 'bot-backend',
      folderWorkspaceId: 'folder:backend',
      chatSessionId: BACKEND_HOME
    })
    const frontend = makeTestBot({
      id: 'bot-frontend',
      name: 'Frontend',
      handle: 'frontend',
      templateId: 'squad-frontend',
      folder: 'bot-frontend',
      folderWorkspaceId: 'folder:frontend',
      chatSessionId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
    })
    const lead = makeTestBot({
      id: 'bot-lead',
      name: '技术经理',
      handle: 'tech-lead',
      templateId: 'squad-tech-lead',
      folder: 'bot-lead',
      folderWorkspaceId: 'folder:lead',
      chatSessionId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
    })
    const otherLead = makeTestBot({
      id: 'bot-other-lead',
      name: '技术经理2',
      handle: 'other-lead',
      templateId: 'squad-tech-lead',
      folder: 'bot-other-lead',
      folderWorkspaceId: 'folder:other-lead',
      chatSessionId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
    })
    const outsider = makeTestBot({
      id: 'bot-outsider',
      name: 'Outsider',
      handle: 'outsider',
      folder: 'bot-outsider',
      folderWorkspaceId: 'folder:outsider',
      chatSessionId: OUTSIDER_HOME
    })
    const bots = [backend, frontend, lead, otherLead, outsider]

    const sessionWorkspaces = new Map<string, string>([
      [BACKEND_MAIN, backend.folderWorkspaceId],
      [BACKEND_THREAD, backend.folderWorkspaceId],
      [BACKEND_FORMER, backend.folderWorkspaceId],
      [BACKEND_HOME, backend.folderWorkspaceId],
      [FRONTEND_MAIN, frontend.folderWorkspaceId],
      [FRONTEND_THREAD, frontend.folderWorkspaceId],
      [FRONTEND_FORMER, frontend.folderWorkspaceId],
      [frontend.chatSessionId!, frontend.folderWorkspaceId],
      [LEAD_MAIN, lead.folderWorkspaceId],
      [lead.chatSessionId!, lead.folderWorkspaceId],
      [OTHER_LEAD_MAIN, otherLead.folderWorkspaceId],
      [otherLead.chatSessionId!, otherLead.folderWorkspaceId],
      [OUTSIDER_HOME, outsider.folderWorkspaceId]
    ])
    const records = new Map(
      [...sessionWorkspaces.entries()].map(([sessionId, workspaceId]) => {
        const record = agentSessionRecordFixture({
          sessionId,
          provider: 'codex',
          conversationName: sessionId,
          location: { workspaceId: folderWorkspaceKey(workspaceId) }
        })
        return [sessionId, { record, view: agentSessionConversationView(record) }]
      })
    )

    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: minimal host surface for itemsWriter and bot chat lookups.
    setStructuredAgentSessionHost({
      deps: {
        store: {
          getRecord: (id: string) => records.get(id)?.record ?? null,
          getConversation: (id: string) => records.get(id)?.view ?? null,
          listConversations: () => [...records.values()].map((entry) => entry.view),
          isSessionTabVisible: () => true
        }
      },
      readStatusSummary: () => undefined
    } as unknown as StructuredAgentSessionHost)

    const changed = vi.fn()
    const sendOwedMail = vi.fn(async () => {})
    const runtime = {
      ensureStructuredAgentSessionHost: async () => {},
      getOrchestrationDb: () => orchDb,
      bots: { enabled: () => true, assertEnabled: () => {}, list: () => bots },
      lookAround: { botOfLook: () => null, botOfTidyUp: () => null },
      notifyBotGroupsChanged: () => {},
      botItems: {
        store: () => store,
        changed,
        sendOwedMail,
        numbers: { saw: () => {} },
        chatRootOf: (id: string) => id,
        chatTitleOf: (id: string) => id,
        chatSource: () => ({ kind: 'chat' as const, title: 'Room' }),
        views: async (items: ReturnType<BotItemsStore['get']>[]) =>
          items.map((item) => ({
            uid: item!.uid,
            number: item!.number,
            owner: { botId: item!.ownerBotId, name: item!.ownerBotId },
            assignee:
              item!.assigneeKind === 'owner'
                ? ({ kind: 'owner' } as const)
                : ({ kind: 'bot', botId: item!.ownerBotId, name: item!.ownerBotId } as const),
            title: item!.title,
            description: item!.description,
            doneMeans: item!.doneMeans,
            status: item!.status,
            chat: { id: item!.chatId, kind: 'chat' as const, title: item!.chatId },
            madeBy: null,
            question: null,
            closeNote: null,
            wait: null,
            links: [],
            version: item!.version,
            lastEventId: `e${item!.lastEventId}`,
            othersLastEventId: 'e1',
            snoozedUntil: null,
            lastActivityAt: item!.lastActivityAt,
            createdAt: item!.createdAt,
            updatedAt: item!.updatedAt,
            closedAt: null
          }))
      }
    }

    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: minimal runtime surface for group item RPC tests.
    const groups = runtimeBotGroups(runtime as never)
    groups.store.put({
      id: 'room-1',
      name: 'Room 1',
      hostId: 'local',
      revision: 1,
      folder: '/work/room-1',
      folderWorkspaceId: 'folder:room-1',
      createdAt: 0,
      members: [
        { botId: backend.id, sessionId: BACKEND_MAIN },
        { botId: frontend.id, sessionId: FRONTEND_MAIN },
        { botId: lead.id, sessionId: LEAD_MAIN }
      ],
      formerSessionIds: [BACKEND_FORMER, FRONTEND_FORMER],
      threads: [
        {
          id: 'thread-1',
          title: 'Thread 1',
          createdAt: 0,
          members: [
            { botId: backend.id, sessionId: BACKEND_THREAD },
            { botId: frontend.id, sessionId: FRONTEND_THREAD },
            { botId: lead.id, sessionId: LEAD_MAIN }
          ]
        }
      ],
      replyMode: { kind: 'mentions' }
    })
    groups.store.put({
      id: 'room-2',
      name: 'Room 2',
      hostId: 'local',
      revision: 1,
      folder: '/work/room-2',
      folderWorkspaceId: 'folder:room-2',
      createdAt: 0,
      members: [{ botId: otherLead.id, sessionId: OTHER_LEAD_MAIN }],
      replyMode: { kind: 'mentions' }
    })

    const rpc = (methodName: string, sessionId: string, params: Record<string, unknown>) => {
      const method = BOT_ITEMS_METHODS.find((m) => m.name === methodName)!
      return method.handler(
        // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: test passes valid params for each named RPC method.
        params as never,
        // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: minimal RPC context for group item unit tests.
        {
          runtime,
          orchestrationCaller: {
            kind: 'session',
            sessionId,
            address: `orca_session_id:${sessionId}`
          }
        } as never
      )
    }

    const addItem = (ownerBotId: string, chatId: string, title: string) =>
      store.add(
        {
          ownerBotId,
          chatId,
          source: { kind: 'chat', title: 'Room' },
          title,
          status: 'working',
          links: []
        },
        { kind: 'bot', botId: ownerBotId, chatId },
        1_000
      ).uid

    return {
      runtime,
      store,
      groups,
      backend,
      frontend,
      lead,
      otherLead,
      outsider,
      rpc,
      addItem,
      sendOwedMail
    }
  }

  it('lets a group member take over another member’s item into the item’s room without waking itself, then finish it', async () => {
    const { store, rpc, addItem, frontend, backend } = setup()
    const mainUid = addItem(backend.id, BACKEND_MAIN, 'Backend main task')
    const threadUid = addItem(backend.id, BACKEND_THREAD, 'Backend thread task')

    // Regular member cannot edit/comment/close directly; error suggests reassigning to self.
    await expect(
      rpc('bots.items.set', FRONTEND_MAIN, { item: mainUid, title: 'Nope' })
    ).rejects.toThrow(/Reassign it to yourself first/)
    await expect(
      rpc('bots.items.comment', FRONTEND_MAIN, { item: mainUid, text: 'Nope' })
    ).rejects.toThrow(/Reassign it to yourself first/)
    await expect(rpc('bots.items.done', FRONTEND_MAIN, { item: mainUid })).rejects.toThrow(
      /Reassign it to yourself first/
    )

    // Reassign main item to self: no wake mail, then done succeeds.
    await rpc('bots.items.reassign', FRONTEND_MAIN, { item: mainUid, to: 'bot:me' })
    expect(store.get(mainUid)).toMatchObject({
      ownerBotId: frontend.id,
      chatId: FRONTEND_MAIN
    })
    expect(store.owedMail(0).mails).toEqual([])
    await rpc('bots.items.done', FRONTEND_MAIN, { item: mainUid, note: 'Taken over and done' })
    expect(store.get(mainUid)?.status).toBe('done')

    // Reassign thread item from main room lands in thread-1's Frontend chat, not main or Home.
    await rpc('bots.items.reassign', FRONTEND_MAIN, { item: threadUid, to: 'bot:me' })
    expect(store.get(threadUid)).toMatchObject({
      ownerBotId: frontend.id,
      chatId: FRONTEND_THREAD
    })
  })

  it('refuses outsiders, owner-assigned items, other groups, private chats, former members, forged callers, and in-transaction moves', async () => {
    const { runtime, store, rpc, addItem, backend, frontend, otherLead } = setup()
    const uid = addItem(backend.id, BACKEND_MAIN, 'Backend task')
    const ownerAssigned = addItem(backend.id, BACKEND_MAIN, 'Owner held task')
    store.reassign(ownerAssigned, { kind: 'owner' }, { kind: 'owner' }, {}, 2_000)
    const homeUid = addItem(backend.id, BACKEND_HOME, 'Private home task')

    await expect(
      rpc('bots.items.reassign', FRONTEND_MAIN, { item: uid, to: 'bot:Outsider' })
    ).rejects.toThrow(/current member of this group/)
    await expect(
      rpc('bots.items.reassign', FRONTEND_MAIN, { item: uid, to: 'owner' })
    ).rejects.toThrow(/only reassign it to a current member/)
    await expect(
      rpc('bots.items.reassign', FRONTEND_MAIN, {
        item: uid,
        to: 'bot:me',
        chat: frontend.chatSessionId
      })
    ).rejects.toThrow(/stay in this group/)
    await expect(
      rpc('bots.items.reassign', FRONTEND_MAIN, { item: ownerAssigned, to: 'bot:me' })
    ).rejects.toThrow(/assigned to your owner/)
    await expect(
      rpc('bots.items.reassign', FRONTEND_MAIN, { item: homeUid, to: 'bot:me' })
    ).rejects.toThrow(/belongs to another bot/)
    await expect(
      rpc('bots.items.reassign', OTHER_LEAD_MAIN, { item: uid, to: `bot:${otherLead.name}` })
    ).rejects.toThrow(/belongs to another bot/)
    await expect(
      rpc('bots.items.reassign', FRONTEND_FORMER, { item: uid, to: 'bot:me' })
    ).rejects.toThrow(/belongs to another bot/)
    await expect(
      rpc('bots.items.reassign', FRONTEND_MAIN, {
        item: uid,
        to: 'bot:me',
        callerSessionId: BACKEND_MAIN
      })
    ).rejects.toThrow(/Only a bot writes items/)

    // In-transaction check rejects when the item moved out of the group after authority was computed.
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: minimal runtime surface for group item RPC tests.
    const authority = botItemGroupAuthority(runtime as never, {
      bot: frontend,
      sessionId: FRONTEND_MAIN
    })!
    const movedUid = addItem(backend.id, BACKEND_MAIN, 'Moved task')
    store.moveOpenChats(backend.id, [BACKEND_MAIN], BACKEND_HOME)
    expect(() =>
      store.reassign(
        movedUid,
        { kind: 'bot', botId: frontend.id, name: frontend.name, chatId: FRONTEND_MAIN },
        { kind: 'bot', botId: frontend.id, chatId: FRONTEND_MAIN },
        {},
        3_000,
        authority
      )
    ).toThrow(/belongs to another bot/)
  })

  it('lets the group tech lead edit, comment, close, and reassign items while recording the lead as author and honoring limits', async () => {
    const { store, rpc, addItem, backend, frontend, lead } = setup()
    const uid = addItem(backend.id, BACKEND_MAIN, 'Backend working task')
    const ownerCanceled = addItem(backend.id, BACKEND_MAIN, 'Owner canceled task')
    store.ownerStatus({ uids: [ownerCanceled], to: 'canceled', reason: 'Stop' }, { kind: 'owner' })
    const homeUid = addItem(backend.id, BACKEND_HOME, 'Backend home task')

    // Tech lead edits, comments, closes, and reassigns within the group.
    await rpc('bots.items.set', LEAD_MAIN, {
      item: uid,
      title: 'Updated by lead',
      description: 'New scope',
      doneMeans: 'Verified',
      status: 'working'
    })
    await rpc('bots.items.comment', LEAD_MAIN, { item: uid, text: 'Lead note' })
    await rpc('bots.items.done', LEAD_MAIN, { item: uid, note: 'Closed by lead' })
    expect(store.get(uid)).toMatchObject({
      title: 'Updated by lead',
      status: 'done',
      ownerBotId: backend.id
    })
    const events = store.events(uid, 0, 20)
    expect(
      events
        .slice(1)
        .every(
          (e) => e.actor.kind === 'bot' && e.actor.botId === lead.id && e.actor.chatId === LEAD_MAIN
        )
    ).toBe(true)

    // Lead can reassign another open item only to a current group member.
    const open2 = addItem(backend.id, BACKEND_MAIN, 'Reassign target check')
    await rpc('bots.items.reassign', LEAD_MAIN, { item: open2, to: `bot:${frontend.name}` })
    expect(store.get(open2)).toMatchObject({ ownerBotId: frontend.id, chatId: FRONTEND_MAIN })
    await expect(
      rpc('bots.items.reassign', LEAD_MAIN, { item: open2, to: 'bot:Outsider' })
    ).rejects.toThrow(/current member of this group/)

    // Lead cannot reopen owner-canceled items, touch home items, or ignore expectedVersion.
    await expect(
      rpc('bots.items.set', LEAD_MAIN, { item: ownerCanceled, status: 'working' })
    ).rejects.toThrow(/Your owner canceled/)
    await expect(rpc('bots.items.done', LEAD_MAIN, { item: homeUid })).rejects.toThrow(
      /belongs to another bot/
    )
    await expect(
      rpc('bots.items.set', LEAD_MAIN, {
        item: open2,
        title: 'Stale',
        expectedVersion: 0
      })
    ).rejects.toThrow(/changed since you looked/)
    // Another group's tech lead is refused.
    await expect(rpc('bots.items.done', OTHER_LEAD_MAIN, { item: open2 })).rejects.toThrow(
      /belongs to another bot/
    )
  })
})
