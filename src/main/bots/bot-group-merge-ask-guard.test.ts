import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { agentSessionConversationView } from '../../shared/agent-session/lifecycle/leases/agent-session-conversation-view'
import { makeTestBot } from '../../shared/bots/bot.test-fixture'
import {
  GROUP_MERGE_ASK_REFUSAL,
  looksLikeGroupMergeQuestion
} from '../../shared/bots/bot-group-merge-ask-guard'
import { folderWorkspaceKey } from '../../shared/workspace/identity/workspace-scope'
import { registerSquadAskTool } from '../mcp-servers/squad-server/squad-ask-tool'
import type { SquadTeam } from '../mcp-servers/squad-server/squad-team-tools'
import { setStructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-registry'
import type { StructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-host'
import { agentSessionRecordFixture } from '../native-chat/testing/agent-session-record-test-fixture'
import { OrchestrationDb } from '../runtime/orchestration/db/orchestration-db'
import { BOT_ITEMS_METHODS } from '../runtime/rpc/methods/bots-items'
import { runtimeBotGroups } from './bot-group-runtime'
import { BotItemsStore } from './bot-items-store'

const MEMBER_SESSION = 'bot-group-member-11111111-1111-4111-8111-111111111111'

describe('looksLikeGroupMergeQuestion', () => {
  it('matches Chinese and English group merge confirmations including inside multi-question asks', () => {
    expect(
      looksLikeGroupMergeQuestion([
        {
          prompt: '要不要合并到 main？',
          options: [{ label: '合并' }, { label: '先不合并' }]
        }
      ])
    ).toBe(true)
    expect(
      looksLikeGroupMergeQuestion([
        {
          prompt: '现在把改动合并回主分支吗？',
          options: [{ label: '现在合并' }, { label: '暂不合并' }]
        }
      ])
    ).toBe(true)
    expect(
      looksLikeGroupMergeQuestion([
        {
          prompt: "Merge this group's changes into main?",
          options: [{ label: 'Merge' }, { label: 'Not yet' }]
        }
      ])
    ).toBe(true)
    expect(
      looksLikeGroupMergeQuestion([
        {
          prompt: '待办转交改好了，要合并到项目里吗？',
          options: [{ label: '合并' }, { label: '先不合并' }]
        }
      ])
    ).toBe(true)
    expect(
      looksLikeGroupMergeQuestion([
        {
          prompt: '四处都改好了，群聊消息区也看过，现在合并吗？',
          options: [{ label: '合并' }, { label: '先不合并' }]
        }
      ])
    ).toBe(true)
    expect(
      looksLikeGroupMergeQuestion([
        {
          prompt: '要合并到 main 吗？',
          options: [{ label: '是' }, { label: '否' }]
        }
      ])
    ).toBe(true)
    expect(
      looksLikeGroupMergeQuestion([
        {
          prompt: '要合并到 main 吗？'
        }
      ])
    ).toBe(true)
    expect(
      looksLikeGroupMergeQuestion([
        {
          prompt: '验收通过，要把代码合并进项目吗？',
          options: [{ label: '合并' }, { label: '再看看' }]
        }
      ])
    ).toBe(true)
    expect(
      looksLikeGroupMergeQuestion([
        {
          prompt: '用哪种颜色？',
          options: [{ label: '蓝色' }, { label: '绿色' }]
        },
        {
          prompt: '把这两个列表的改动合并到 main 吗？',
          options: [{ label: '合并' }, { label: '先不合并' }]
        }
      ])
    ).toBe(true)
  })

  it('allows ordinary product, UI, PR, and commit questions', () => {
    expect(
      looksLikeGroupMergeQuestion([
        {
          prompt: '两个列表要合并显示吗？',
          options: [{ label: '合并显示' }, { label: '分开显示' }]
        }
      ])
    ).toBe(false)
    expect(
      looksLikeGroupMergeQuestion([
        {
          prompt: '两个列表要合并显示吗？',
          options: [{ label: '合并' }, { label: '先不合并' }]
        }
      ])
    ).toBe(false)
    expect(
      looksLikeGroupMergeQuestion([
        {
          prompt: '两个列表要合并吗？',
          options: [{ label: '合并' }, { label: '先不合并' }]
        }
      ])
    ).toBe(false)
    expect(
      looksLikeGroupMergeQuestion([
        {
          prompt: '要把这两个待办合并成一条吗？',
          options: [{ label: '合并' }, { label: '保持两条' }]
        }
      ])
    ).toBe(false)
    expect(
      looksLikeGroupMergeQuestion([
        {
          prompt: '要把这两个按钮合并成一个吗？',
          options: [{ label: '合并' }, { label: '保持两个' }]
        }
      ])
    ).toBe(false)
    expect(
      looksLikeGroupMergeQuestion([
        {
          prompt: 'Merge these two tables in the UI?',
          options: [{ label: 'Merge' }, { label: 'Keep separate' }]
        }
      ])
    ).toBe(false)
    expect(
      looksLikeGroupMergeQuestion([
        {
          prompt: '合并冲突怎么解决？',
          options: [{ label: '保留本地' }, { label: '保留主分支' }]
        }
      ])
    ).toBe(false)
    expect(
      looksLikeGroupMergeQuestion([
        {
          prompt: '要不要合并这两个 PR？',
          options: [{ label: '合并' }, { label: '先不合并' }]
        }
      ])
    ).toBe(false)
    expect(
      looksLikeGroupMergeQuestion([
        {
          prompt: '要不要提交代码？',
          options: [{ label: '提交' }, { label: '先不提交' }]
        }
      ])
    ).toBe(false)
  })
})

describe('bots.items.set merge ask guard', () => {
  const dirs: string[] = []
  const closers: (() => void)[] = []

  afterEach(() => {
    setStructuredAgentSessionHost(null)
    closers.splice(0).forEach((close) => close())
    dirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true }))
  })

  function setup(withCopy: boolean) {
    const dir = mkdtempSync(join(tmpdir(), 'orca-merge-ask-guard-'))
    dirs.push(dir)
    const orchDb = new OrchestrationDb(join(dir, 'orchestration.db'))
    const store = BotItemsStore.open(join(dir, 'bot-items.sqlite'))
    closers.push(() => {
      store.dispose()
      orchDb.close()
    })
    const bot = makeTestBot({
      id: 'bot-1',
      name: 'Backend',
      folder: 'bot-1',
      folderWorkspaceId: 'folder:bot-1'
    })
    const record = agentSessionRecordFixture({
      sessionId: MEMBER_SESSION,
      provider: 'codex',
      conversationName: 'Room',
      location: { workspaceId: folderWorkspaceKey(bot.folderWorkspaceId) }
    })
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: minimal host surface for itemsWriter.
    setStructuredAgentSessionHost({
      deps: {
        store: {
          getRecord: (id: string) => (id === MEMBER_SESSION ? record : null),
          getConversation: (id: string) =>
            id === MEMBER_SESSION ? agentSessionConversationView(record) : null,
          listConversations: () => [agentSessionConversationView(record)],
          isSessionTabVisible: () => true
        }
      },
      readStatusSummary: () => undefined
    } as unknown as StructuredAgentSessionHost)

    const repoPath = join(dir, 'repo')
    const runtime = {
      ensureStructuredAgentSessionHost: async () => {},
      getOrchestrationDb: () => orchDb,
      bots: { enabled: () => true, assertEnabled: () => {}, list: () => [bot] },
      lookAround: { botOfLook: () => null, botOfTidyUp: () => null },
      listRepos: () => [
        { id: 'repo-1', path: repoPath, displayName: 'Repo', badgeColor: '', addedAt: 0 }
      ],
      listProjects: () => [{ id: 'proj-1', displayName: 'Proj', sourceRepoIds: ['repo-1'] }],
      isWorkspaceNotificationMuted: () => false,
      dispatchOwnerNotice: () => {},
      requireStore: () => ({ getSettings: () => ({ notifications: undefined }) }),
      notifyBotGroupsChanged: () => {},
      botItems: {
        store: () => store,
        changed: vi.fn(),
        sendOwedMail: vi.fn(async () => {}),
        numbers: { saw: () => {} },
        chatRootOf: (id: string) => id,
        chatTitleOf: (id: string) => id,
        chatSource: () => ({ kind: 'chat' as const, title: 'Room' }),
        views: async (items: ReturnType<BotItemsStore['get']>[]) =>
          items.map((item) => ({
            uid: item!.uid,
            number: item!.number,
            owner: { botId: item!.ownerBotId, name: item!.ownerBotId },
            assignee: { kind: 'bot' as const, botId: item!.ownerBotId, name: item!.ownerBotId },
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
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: minimal runtime surface for merge ask guard tests.
    const groups = runtimeBotGroups(runtime as never)
    groups.store.put({
      id: 'room-1',
      name: 'Room 1',
      hostId: 'local',
      revision: 1,
      folder: '/work/room-1',
      folderWorkspaceId: 'folder:room-1',
      projectId: 'proj-1',
      createdAt: 0,
      members: [{ botId: bot.id, sessionId: MEMBER_SESSION }],
      replyMode: { kind: 'mentions' }
    })
    if (withCopy) {
      groups.code.update('room-1', () => ({
        copy: {
          repoId: 'repo-1',
          path: join(dir, 'copy'),
          branch: 'squad/room/room-1',
          target: 'main',
          createdAt: 1,
          setup: { state: 'none' }
        }
      }))
    }
    const setMethod = BOT_ITEMS_METHODS.find((m) => m.name === 'bots.items.set')!
    const callSet = (params: Record<string, unknown>) =>
      setMethod.handler(
        // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: test passes valid bots.items.set params.
        params as never,
        // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: minimal RPC context for merge ask guard tests.
        {
          runtime,
          orchestrationCaller: {
            kind: 'session',
            sessionId: MEMBER_SESSION,
            address: `orca_session_id:${MEMBER_SESSION}`
          }
        } as never
      )
    const uid = store.add(
      {
        ownerBotId: bot.id,
        chatId: MEMBER_SESSION,
        source: { kind: 'chat', title: 'Room' },
        title: 'Existing task',
        status: 'working',
        links: []
      },
      { kind: 'bot', botId: bot.id, chatId: MEMBER_SESSION },
      100
    ).uid
    return { callSet, store, uid }
  }

  it('refuses merge questions in rooms with their own copy and allows product questions and in-place rooms', async () => {
    const withCopy = setup(true)
    const mergeAsk = {
      questions: [
        {
          prompt: '要不要合并到 main？',
          options: [{ label: '合并' }, { label: '先不合并' }]
        }
      ]
    }
    const productAsk = {
      questions: [
        {
          prompt: '两个列表要合并显示吗？',
          options: [{ label: '合并显示' }, { label: '分开显示' }]
        }
      ]
    }
    await expect(
      withCopy.callSet({ item: withCopy.uid, status: 'needs_you', ask: mergeAsk })
    ).rejects.toThrow(GROUP_MERGE_ASK_REFUSAL)
    await expect(
      withCopy.callSet({ item: '_', status: 'needs_you', check: true, ask: mergeAsk })
    ).rejects.toThrow(GROUP_MERGE_ASK_REFUSAL)
    expect(
      await withCopy.callSet({ item: '_', status: 'needs_you', check: true, ask: productAsk })
    ).toBeNull()
    expect(
      (await withCopy.callSet({ item: withCopy.uid, status: 'needs_you', ask: productAsk }))?.item
        .status
    ).toBe('needs_you')

    const inPlace = setup(false)
    expect(
      (await inPlace.callSet({ item: inPlace.uid, status: 'needs_you', ask: mergeAsk }))?.item
        .status
    ).toBe('needs_you')
  })

  it('leaves no canceled empty to-do when ask_owner is refused for a merge question', async () => {
    const calls: string[][] = []
    let handler: ((input: Record<string, unknown>) => Promise<unknown>) | null = null
    const server = {
      registerTool: (_name: string, _meta: unknown, fn: typeof handler) => {
        handler = fn
      }
    }
    const team: SquadTeam = {
      run: async (argv) => {
        calls.push(argv)
        if (argv.includes('--check')) {
          return { ok: false, text: GROUP_MERGE_ASK_REFUSAL }
        }
        return { ok: false, text: GROUP_MERGE_ASK_REFUSAL }
      },
      readMemory: async () => '',
      addMemory: async () => {}
    }
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: minimal McpServer stub capturing the registered tool handler.
    registerSquadAskTool(server as never, team)

    const result = await handler!({
      questions: [
        {
          question: '要不要合并到 main？',
          options: [{ label: '合并' }, { label: '先不合并' }]
        }
      ]
    })
    expect(result).toEqual({
      isError: true,
      content: [{ type: 'text', text: GROUP_MERGE_ASK_REFUSAL }]
    })
    expect(calls.some((argv) => argv[2] === 'add')).toBe(false)
    expect(calls.some((argv) => argv[2] === 'cancel')).toBe(false)

    // With explicit `todo`, it returns the refusal directly without falling through to `add`.
    calls.length = 0
    const withTodo = await handler!({
      todo: '42',
      questions: [
        {
          question: '要不要合并到 main？',
          options: [{ label: '合并' }, { label: '先不合并' }]
        }
      ]
    })
    expect(withTodo).toEqual({
      isError: true,
      content: [{ type: 'text', text: GROUP_MERGE_ASK_REFUSAL }]
    })
    expect(calls).toHaveLength(1)
    expect(calls[0]).toContain('--id=42')
  })
})
