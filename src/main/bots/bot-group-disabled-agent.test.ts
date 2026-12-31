import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installFakeAppEnvironment } from '../../../config/scripts/test-runtime/environment/vitest-host-ports-setup'
import type { TuiAgent } from '../../shared/agent-launch/catalog/tui-agent'
import type { Bot } from '../../shared/bot-types'
import { makeTestBot } from '../../shared/bots/bot.test-fixture'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { OrchestrationDb } from '../runtime/orchestration/db/orchestration-db'
import { sendBotGroupAutomationRun } from './bot-group-automation-run'
import { assertGroupQueuedMessageAllowed, sendBotGroupMessage } from './bot-group-delivery'
import { handOffGroupMentions } from './bot-group-mention-handoffs'
import { runtimeBotGroups } from './bot-group-runtime'

const hostCalls = vi.hoisted(() => ({ requireHost: 0, sendTurn: 0 }))
vi.mock('./bot-chat-session', () => ({
  requireStructuredHost: async () => {
    hostCalls.requireHost += 1
    throw new Error('must not open structured host for disabled engine')
  }
}))
vi.mock('../runtime/orchestration/turn-delivery/send-agent-turn', () => ({
  sendAgentTurn: async () => {
    hostCalls.sendTurn += 1
    return {
      kind: 'refused',
      refusal: { code: 'structured_agent_session_unsupported', message: 'unexpected' }
    }
  }
}))
vi.mock('./bot-group-completed-replies', () => ({ completedGroupReplies: async () => new Map() }))
vi.mock('./bot-group-member-agent', () => ({
  settleMemberAgents: async (_groups: unknown, groupId: string) =>
    runtimeBotGroups(currentRuntime).store.get(groupId)
}))

let directory = ''
let db: OrchestrationDb
let currentRuntime: OrcaRuntimeService
let disabled: TuiAgent[] = []

function setupRoom() {
  const bots: Bot[] = [
    makeTestBot({
      id: 'bot-claude',
      name: 'Scout',
      folder: 'bot-claude',
      folderWorkspaceId: 'folder:bot-claude',
      agent: 'claude'
    }),
    makeTestBot({
      id: 'bot-codex',
      name: 'Builder',
      folder: 'bot-codex',
      folderWorkspaceId: 'folder:bot-codex',
      agent: 'codex'
    })
  ]
  const ports = {
    getOrchestrationDb: () => db,
    requireStore: () => ({ getSettings: () => ({ disabledTuiAgents: disabled }) }),
    ensureStructuredAgentSessionHost: async () => undefined,
    bots: {
      assertEnabled: () => {},
      enabled: () => true,
      list: () => bots
    },
    notifyBotGroupsChanged: () => {}
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: tests exercise only these runtime ports.
  currentRuntime = ports as unknown as OrcaRuntimeService
  const groups = runtimeBotGroups(currentRuntime)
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
  return { groups, bots }
}

beforeEach(() => {
  disabled = ['codex']
  hostCalls.requireHost = 0
  hostCalls.sendTurn = 0
  directory = mkdtempSync(join(tmpdir(), 'orca-group-disabled-'))
  installFakeAppEnvironment({ getPath: () => directory })
  db = new OrchestrationDb(join(directory, 'orchestration.db'))
})

afterEach(() => {
  db.close()
  rmSync(directory, { recursive: true, force: true })
})

describe('disabled engine refusal in bot groups', () => {
  it('immediately records groupBotAgentDisabled without starting host or altering bot.agent, and recovers on re-enable', async () => {
    const { groups, bots } = setupRoom()
    const sent = await sendBotGroupMessage(groups, {
      groupId: 'room-1',
      revision: 1,
      messageId: 'msg-disabled',
      text: '@Builder please check this'
    })
    const [turn] = sent.turns
    expect(turn.failure).toEqual({ code: 'groupBotAgentDisabled', params: { agent: 'Codex' } })
    expect(turn.error).toContain('Codex isn’t installed')
    expect(groups.store.pendingContext(turn.operationId)).toBeNull()
    expect(bots[1].agent).toBe('codex')
    expect(hostCalls.requireHost).toBe(0)
    expect(hostCalls.sendTurn).toBe(0)

    disabled = []
    const resumed = await sendBotGroupMessage(groups, {
      groupId: 'room-1',
      revision: 1,
      messageId: 'msg-reenabled',
      text: '@Builder try again'
    })
    expect(resumed.turns[0].error).toBeUndefined()
    expect(resumed.turns[0].failure).toBeUndefined()
    expect(resumed.turns[0].agent).toBe('codex')
  })

  it('records disabled hand-off failure immediately without leaving pending delivery', async () => {
    const { groups } = setupRoom()
    disabled = []
    const post = await sendBotGroupMessage(groups, {
      groupId: 'room-1',
      revision: 1,
      messageId: 'msg-source',
      text: '@Scout start'
    })
    const [sourceTurn] = post.turns
    disabled = ['codex']
    await handOffGroupMentions(groups, post, sourceTurn, {
      full: 'Handing to @Builder',
      saved: 'Handing to @Builder'
    })
    const handoff = groups.store.message(`handoff:${sourceTurn.operationId}:bot-codex`)
    expect(handoff?.turns[0].failure).toEqual({
      code: 'groupBotAgentDisabled',
      params: { agent: 'Codex' }
    })
    expect(groups.store.pendingContext(handoff!.turns[0].operationId)).toBeNull()
    expect(groups.store.message('msg-source')?.turns[0].handedOff).toContain('bot-codex')
    expect(hostCalls.sendTurn).toBe(0)
  })

  it('rejects queued delivery and group automation when engine is disabled', async () => {
    const { groups, bots } = setupRoom()
    disabled = []
    const post = await sendBotGroupMessage(groups, {
      groupId: 'room-1',
      revision: 1,
      messageId: 'msg-queued',
      text: '@Builder run later'
    })
    const [turn] = post.turns
    disabled = ['codex']
    expect(() => assertGroupQueuedMessageAllowed(groups, turn.sessionId, turn.operationId)).toThrow(
      'Codex isn’t installed'
    )
    expect(groups.store.message('msg-queued')?.turns[0].failure).toEqual({
      code: 'groupBotAgentDisabled',
      params: { agent: 'Codex' }
    })

    await expect(
      sendBotGroupAutomationRun(groups, bots[1], 'bot-group-member-bot-codex', 'Nightly check')
    ).rejects.toThrow('Codex isn’t installed')
    const latest = groups.store.roomMessages('room-1', undefined, 5).at(-1)
    expect(latest?.turns[0].failure).toEqual({
      code: 'groupBotAgentDisabled',
      params: { agent: 'Codex' }
    })
    expect(groups.store.pendingContext(latest!.turns[0].operationId)).toBeNull()
    expect(hostCalls.sendTurn).toBe(0)
  })
})
