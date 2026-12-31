import { describe, expect, it, vi } from 'vitest'
import type { Bot } from '../../shared/bot-types'
import { formatOrcaSessionAddress } from '../../shared/agent-session/identity/orca-session-address'
import { testOrcaSessionId } from '../../shared/agent-session/identity/orca-session-address-test-fixture'
import { groupMemberOptionsAfterLaunchEdit } from '../../shared/bots/bot-launch'
import { applyBotUpdates, type BotHostUpdates } from '../../shared/rpc-contract/bots-params'
import { folderWorkspaceKey } from '../../shared/workspace/identity/workspace-scope'
import { setStructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { OrchestrationDb } from '../runtime/orchestration/db/orchestration-db'
import { updateBot } from '../runtime/rpc/methods/bots-update'
import type { RpcContext } from '../runtime/rpc/core'
import { BotGroupStore } from './bot-group-store'
import { keepSessionPicksOnBot } from './bot-session-option-picks'
import { makeTestBot } from './bot.test-fixture'
import { botLaunchOptionsMatch } from './bot-start-options'
import {
  createQueuedMessageTestRig,
  QUEUED_RIG_CALLER
} from '../native-chat/agent-session-wire/host/testing/structured-agent-session-queued-message-rig.test-fixture'
import {
  HOST_TEST_LOCATION,
  hostTestAttachParams,
  hostTestOperationId
} from '../native-chat/agent-session-wire/host/testing/structured-agent-session-host-test-data.test-fixture'
import { eventually } from '../native-chat/agent-session-wire/host/testing/structured-agent-session-queued-message-rig-provider.test-fixture'

describe('bot launch settings apply on the next turn', () => {
  it('propagates updates to warm and batched at-rest home chats, skips non-eligible chats, and preserves in-flight clears', async () => {
    const m = 'claude-sonnet-4-6'
    const sonnet = { model: m, effort: 'medium' }
    const workerId = testOrcaSessionId('bot-home-worker')
    let saved = makeTestBot({
      id: 'bot-1',
      agent: 'claude',
      folderWorkspaceId: 'home-bot-1',
      chatSessionId: 'home-chat',
      launch: { model: m, options: { effort: 'medium', fastMode: 'true' } }
    })
    const ws = folderWorkspaceKey(saved.folderWorkspaceId)
    const loc = { ...HOST_TEST_LOCATION, workspaceId: ws, workspaceKind: 'folder' as const }
    const cur = await createQueuedMessageTestRig({
      agent: 'claude',
      sessionId: 'home-chat',
      restartable: true,
      location: loc,
      attach: { options: { ...sonnet, fastMode: 'true', interactionMode: 'plan' } }
    })
    const db = new OrchestrationDb(':memory:')
    try {
      const listAuto = vi.fn(() => ({ automations: [] }))
      setStructuredAgentSessionHost(cur.host)
      const editBot = async (
        _id: string,
        edit: BotHostUpdates | ((c: Bot) => BotHostUpdates | null)
      ) => {
        const u = typeof edit === 'function' ? edit(saved) : edit
        saved = u ? { ...applyBotUpdates(saved, u), updatedAt: saved.updatedAt + 1 } : saved
        return saved
      }
      const runtime = {
        bots: { list: () => [saved], update: editBot },
        ensureStructuredAgentSessionHost: async () => undefined,
        getOrchestrationDb: () => db,
        listAutomationsForScope: listAuto,
        listAutomationRunsByAutomation: () => new Map(),
        requireStore: () => ({ getSettings: () => ({}) })
      }
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: narrow RpcContext subset exercised by updateBot.
      const ctx = { runtime } as unknown as RpcContext
      const save = (launch: Bot['launch'] | null) =>
        updateBot({ botId: saved.id, updates: { launch } }, ctx)
      const seed = async (
        sid: string,
        options: Record<string, string>,
        locWs = ws,
        codex = false
      ) => {
        const prov = codex ? 'codex' : 'claude'
        const p = hostTestAttachParams(null, {
          agent: prov,
          provider: prov,
          accountHome: { variable: codex ? 'CODEX_HOME' : 'CLAUDE_CONFIG_DIR', path: `/f/${prov}` },
          location: { ...loc, workspaceId: locWs },
          options
        })
        delete p.providerHandle
        Object.assign(p.envelope, { sessionId: sid, clientOperationId: hostTestOperationId() })
        expect(await cur.host.create(QUEUED_RIG_CALLER, p)).toMatchObject({ ok: true })
      }
      const send = async (text: string, settle?: string, carried?: Record<string, string>) => {
        const idx = cur.dispatch.mock.calls.length
        const res = await cur.send(text, undefined, carried ? { carried } : { internal: true })
          .result
        expect(res).toMatchObject({ ok: true })
        await eventually(() => expect(cur.dispatch.mock.calls.length).toBeGreaterThan(idx))
        const d = cur.dispatch.mock.calls[idx]![0]
        if (settle) {
          await cur.settleAccepted(d.clientMessageId, settle)
        }
        return d
      }
      const rec = (id: string) => cur.store.getRecord(id)?.options
      await send('t1', 't-1')
      const opens = cur.starts.mock.calls.length
      await save({ model: m, options: { effort: 'high' } })
      expect(listAuto).not.toHaveBeenCalled()
      expect(rec('home-chat')).toEqual({ model: m, effort: 'high', interactionMode: 'plan' })
      const t2 = await send('t2')
      expect(cur.starts.mock.calls.length).toBe(opens)
      expect(t2.executionOptions).toMatchObject({ model: m, effort: 'high', fastMode: 'false' })
      await cur.settleAccepted(t2.clientMessageId, 't-2')
      await seed('other-ws', sonnet, 'folder:unrelated')
      await seed('other-provider', { model: 'gpt-5.4' }, undefined, true)
      await seed('bot-group-member-room1-bot1', sonnet)
      await seed(workerId, { model: 'claude-haiku-4-5' })
      for (const id of ['at-rest-1', 'at-rest-2']) {
        await seed(id, sonnet)
        await cur.host.close(id, 'evict')
      }
      db.createDispatchContext({
        taskId: db.createTask({ runId: 'run_legacy_local', spec: 'worker' }).id,
        assigneeHandle: formatOrcaSessionAddress(workerId),
        creator: { kind: 'session', orcaSessionId: testOrcaSessionId('bot-home-creator') },
        maxDepth: Number.MAX_SAFE_INTEGER
      })
      const listSpy = vi.spyOn(cur.store, 'listRecords')
      const batchSpy = vi.spyOn(cur.store, 'replaceAtRestOptions')
      const seen: string[] = []
      const unsub = cur.host.subscribeStatus({
        id: 'sub',
        emit: (e) => {
          if (e.type === 'status' && e.session.sessionId === 'home-chat') {
            seen.push(`${e.session.model}:${e.session.effort}`)
          }
        }
      })
      const next = { model: 'claude-opus-4-6', effort: 'high' }
      await save({ model: next.model, options: { effort: 'high' } })
      expect([listSpy.mock.calls.length, batchSpy.mock.calls.length]).toEqual([0, 1])
      expect(rec('home-chat')).toEqual({ ...next, interactionMode: 'plan' })
      expect([rec('at-rest-1'), rec('at-rest-2')]).toEqual([next, next])
      expect([rec('other-ws'), rec('bot-group-member-room1-bot1')]).toEqual([sonnet, sonnet])
      expect(rec('other-provider')).toEqual({ model: 'gpt-5.4' })
      expect(rec(workerId)).toEqual({ model: 'claude-haiku-4-5' })
      await eventually(() => expect(seen).toContain('claude-opus-4-6:high'))
      unsub()
      const t3 = await send('t3')
      expect(cur.starts.mock.calls.length).toBe(opens)
      expect(t3.executionOptions).toMatchObject({ ...next, interactionMode: 'plan' })
      const q = await cur.send('queued', 'queue-if-active', { internal: true }).result
      expect(q).toMatchObject({ ok: true })
      await save(null)
      expect(cur.host.agentRunning('home-chat')).toBe(true)
      expect(rec('home-chat')).toEqual({ interactionMode: 'plan' })
      await cur.settleAccepted(t3.clientMessageId, 't-3')
      await eventually(() => expect(cur.dispatch.mock.calls.length).toBeGreaterThanOrEqual(4))
      await cur.settleAccepted(cur.dispatch.mock.calls[3]![0].clientMessageId, 't-4')
      expect(rec('home-chat')).toEqual({ interactionMode: 'plan' })
      const t5 = await send('fresh')
      expect(cur.starts.mock.calls.length).toBeGreaterThan(opens)
      expect(t5.executionOptions?.model ?? t5.executionOptions?.effort).toBeUndefined()
      await cur.settleAccepted(t5.clientMessageId, 't-5')
      const opensAfter = cur.starts.mock.calls.length
      await send('t6', 't-6', { model: m, effort: 'high' })
      await send('t7', 't-7', { model: m, effort: 'high' })
      expect(cur.starts.mock.calls.length).toBe(opensAfter)
      expect(rec('home-chat')).toMatchObject({ model: m, effort: 'high' })
      expect(botLaunchOptionsMatch('claude', sonnet, { ...sonnet, fastMode: 'false' })).toBe(true)
      expect(botLaunchOptionsMatch('claude', sonnet, { model: 'claude-opus-4-6' })).toBe(false)
      expect(botLaunchOptionsMatch('claude', sonnet, {})).toBe(false)
    } finally {
      vi.restoreAllMocks()
      setStructuredAgentSessionHost(null)
      await cur.dispose()
      db.close()
    }
  })

  it('syncs group rooms and threads by edited key, keeps group model overrides, never interrupts active turns, and skips other agents', async () => {
    const [sonnet, opus, haiku] = ['claude-sonnet-4-6', 'claude-opus-4-6', 'claude-haiku-4-5']
    const start = { model: sonnet, effort: 'medium' }
    let saved = makeTestBot({
      id: 'bot-group-sync',
      agent: 'claude',
      folderWorkspaceId: 'home-bot-group-sync',
      launch: { model: sonnet, options: { effort: 'medium' } }
    })
    const [room, thread, custom] = [
      'bot-group-member-room',
      'bot-group-member-thread',
      'bot-group-member-custom'
    ]
    const location = {
      ...HOST_TEST_LOCATION,
      workspaceId: folderWorkspaceKey(saved.folderWorkspaceId),
      workspaceKind: 'folder' as const
    }
    const cur = await createQueuedMessageTestRig({
      agent: 'claude',
      sessionId: room,
      restartable: true,
      location,
      attach: { options: start }
    })
    const db = new OrchestrationDb(':memory:')
    try {
      setStructuredAgentSessionHost(cur.host)
      const createMember = async (sessionId: string, evict = false) => {
        const p = hostTestAttachParams(null, {
          agent: 'claude',
          provider: 'claude',
          accountHome: { variable: 'CLAUDE_CONFIG_DIR', path: '/f/claude' },
          location,
          options: start
        })
        delete p.providerHandle
        Object.assign(p.envelope, { sessionId, clientOperationId: hostTestOperationId() })
        expect(await cur.host.create(QUEUED_RIG_CALLER, p)).toMatchObject({ ok: true })
        if (evict) {
          await cur.host.close(sessionId, 'evict')
        }
      }
      await createMember(thread, true)
      await createMember(custom)
      new BotGroupStore(db).put({
        id: 'g-1',
        name: 'Sync Room',
        hostId: 'local',
        revision: 1,
        folder: 'sync-room',
        folderWorkspaceId: 'home-group-1',
        createdAt: 1,
        replyMode: { kind: 'all' },
        members: [{ botId: saved.id, sessionId: room }],
        threads: [
          {
            id: 'bot-group-thread-1',
            createdAt: 2,
            members: [{ botId: saved.id, sessionId: thread }]
          }
        ]
      })
      new BotGroupStore(db).put({
        id: 'g-2',
        name: 'Custom Room',
        hostId: 'local',
        revision: 1,
        folder: 'custom-room',
        folderWorkspaceId: 'home-group-2',
        createdAt: 3,
        replyMode: { kind: 'all' },
        members: [{ botId: saved.id, sessionId: custom }]
      })
      const runtime = {
        bots: {
          enabled: () => true,
          list: () => [saved],
          update: async (
            _id: string,
            edit: BotHostUpdates | ((c: Bot) => BotHostUpdates | null)
          ) => {
            const u = typeof edit === 'function' ? edit(saved) : edit
            saved = u ? { ...applyBotUpdates(saved, u), updatedAt: saved.updatedAt + 1 } : saved
            return saved
          }
        },
        ensureStructuredAgentSessionHost: async () => undefined,
        getOrchestrationDb: () => db,
        getExistingOrchestrationDb: () => db,
        listAutomationsForScope: () => ({ automations: [] }),
        listAutomationRunsByAutomation: () => new Map(),
        requireStore: () => ({ getSettings: () => ({}) })
      }
      // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: narrow RpcContext subset exercised by updateBot.
      const ctx = { runtime } as unknown as RpcContext
      const save = (updates: Parameters<typeof updateBot>[0]['updates']) =>
        updateBot({ botId: saved.id, updates }, ctx)
      const pick = async (sessionId: string, key: 'model' | 'effort', value: string) => {
        const envelope = {
          ...cur.envelope(
            { key, value },
            'agentSession.setOption',
            hostTestOperationId(),
            sessionId
          ),
          expectedRuntimeFence: cur.store.getConversation(sessionId)!.currentFence
        }
        expect(
          await cur.host.mutations.setOption(QUEUED_RIG_CALLER, { envelope, key, value })
        ).toMatchObject({
          ok: true
        })
        await keepSessionPicksOnBot(ctx.runtime.bots, {
          type: 'apply-picks',
          agent: 'claude',
          sessionId,
          picks: [{ modelId: value, optionId: key, value }]
        })
      }
      const opts = () => [room, thread, custom].map((id) => cur.store.getRecord(id)?.options)
      const pickedKeys = (id: string) => cur.store.getRecord(id)?.pickedOptionKeys

      // Picking a model in a group keeps the bot config untouched and records pickedOptionKeys.
      await pick(custom, 'model', haiku)
      expect(saved.launch?.model).toBe(sonnet)
      expect(opts()[2]).toEqual({ model: haiku, effort: 'medium' })
      expect(pickedKeys(custom)).toEqual(['model'])

      // Effort-only edit updates room and thread, leaves custom group's model alone.
      await save({ launch: { model: sonnet, options: { effort: 'high' } } })
      expect(opts()[0]).toEqual({ model: sonnet, effort: 'high' })
      expect(opts()[1]).toEqual({ model: sonnet, effort: 'high' })
      expect(opts()[2]?.model).toBe(haiku)

      // Model-only edit keeps each group's existing effort, and skips the explicitly picked group.
      await pick(room, 'effort', 'low')
      expect(pickedKeys(room)).toEqual(['effort'])
      await save({ launch: { model: opus, options: { effort: 'high' } } })
      expect(opts()).toEqual([
        { model: opus, effort: 'low' },
        { model: opus, effort: 'high' },
        { model: haiku, effort: 'high' }
      ])

      // Editing model during an active turn never interrupts it; next turn uses the new model.
      const running = await cur.workingSend()
      await save({ launch: { model: sonnet, options: { effort: 'high' } } })
      expect(cur.host.agentRunning(room)).toBe(true)
      expect(opts()).toEqual([
        { model: sonnet, effort: 'low' },
        { model: sonnet, effort: 'high' },
        { model: haiku, effort: 'high' }
      ])
      await cur.settleAccepted(running, 't-1')
      const nextTurn = await cur.workingSend()
      expect(cur.dispatch.mock.calls.at(-1)![0].executionOptions).toMatchObject({
        model: sonnet,
        effort: 'low'
      })
      await cur.settleAccepted(nextTurn, 't-2')

      // When bot catches up to the picked value, pickedOptionKeys clears so future edits follow again.
      await save({ launch: { model: haiku, options: { effort: 'low' } } })
      expect(pickedKeys(custom)).toBeUndefined()
      expect(pickedKeys(room)).toBeUndefined()
      await save({ launch: { model: opus, options: { effort: 'medium' } } })
      expect(opts()).toEqual([
        { model: opus, effort: 'medium' },
        { model: opus, effort: 'medium' },
        { model: opus, effort: 'medium' }
      ])

      // Changing engine leaves existing member records intact for bot-group-member-agent.ts.
      const beforeAgentSwitch = opts()
      await save({ agent: 'codex', launch: { model: 'gpt-5.4' } })
      expect(opts()).toEqual(beforeAgentSwitch)

      // 1) Legacy group that missed a sync (model differs, no pickedOptionKeys) follows the next edit.
      expect(
        groupMemberOptionsAfterLaunchEdit(
          'claude',
          { model: 'claude-stale-old', effort: 'low' },
          { model: opus, effort: 'low' },
          ['model'],
          []
        )
      ).toEqual({ options: { model: opus, effort: 'low' }, pickedOptionKeys: [] })

      // 2) Default-model bot whose group recorded the actual default model (no pickedOptionKeys) follows.
      expect(
        groupMemberOptionsAfterLaunchEdit(
          'claude',
          { model: 'claude-fake', effort: 'medium' },
          { model: sonnet, effort: 'medium' },
          ['model'],
          []
        )
      ).toEqual({ options: { model: sonnet, effort: 'medium' }, pickedOptionKeys: [] })

      // 3) Explicitly picked model/effort stays when bot edits to a different value.
      expect(
        groupMemberOptionsAfterLaunchEdit(
          'claude',
          { model: haiku, effort: 'low' },
          { model: sonnet, effort: 'high' },
          ['model', 'effort'],
          ['model', 'effort']
        )
      ).toEqual({ options: { model: haiku, effort: 'low' }, pickedOptionKeys: ['model', 'effort'] })

      // 4) Switching model drops incompatible efforts and clears their pick record.
      expect(
        groupMemberOptionsAfterLaunchEdit(
          'codex',
          { model: 'gpt-5.6-sol', effort: 'ultra' },
          { model: 'gpt-5.5', effort: 'medium' },
          ['model'],
          ['effort']
        )
      ).toEqual({ options: { model: 'gpt-5.5' }, pickedOptionKeys: [] })
      expect(
        groupMemberOptionsAfterLaunchEdit(
          'kiro',
          { model: 'm/a', effort: 'high' },
          { model: 'm/b', effort: 'medium' },
          ['model'],
          ['effort']
        )
      ).toEqual({ options: { model: 'm/b' }, pickedOptionKeys: [] })
      // At-rest group with pickedOptionKeys clears its pick when the bot matches the same value.
      const threadRec = cur.store.getRecord(thread)!
      await cur.store.replaceAtRestOptions([
        {
          sessionId: thread,
          fence: threadRec.lease.runtimeFence,
          expectedUpdatedAt: threadRec.updatedAt,
          expectedOptions: threadRec.options ?? {},
          options: { model: haiku, effort: 'high' },
          pickedOptionKeys: ['model'],
          now: threadRec.updatedAt + 1
        }
      ])
      saved = { ...saved, agent: 'claude', launch: { model: opus, options: { effort: 'high' } } }
      await save({ launch: { model: haiku, options: { effort: 'high' } } })
      expect(pickedKeys(thread)).toBeUndefined()
      await save({ launch: { model: sonnet, options: { effort: 'high' } } })
      expect(cur.store.getRecord(thread)?.options?.model).toBe(sonnet)
    } finally {
      vi.restoreAllMocks()
      setStructuredAgentSessionHost(null)
      await cur.dispose()
      db.close()
    }
  })
})
