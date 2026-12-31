import { afterEach, expect, it, vi } from 'vitest'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { agentSessionConversationCommandFields } from '../../shared/agent-session/conversation-context/agent-session-conversation-command'
import { computeAgentSessionPayloadFingerprint } from '../../shared/agent-session/lifecycle/operations/agent-session-mutation-envelope'
import { folderWorkspaceKey } from '../../shared/workspace/identity/workspace-scope'
import type { BotGroup } from '../../shared/bots/bot-group'
import { setStructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-registry'
import {
  HOST_TEST_LOCATION,
  hostTestOperationId
} from '../native-chat/agent-session-wire/host/testing/structured-agent-session-host-test-data.test-fixture'
import {
  createQueuedMessageTestRig,
  QUEUED_RIG_CALLER
} from '../native-chat/agent-session-wire/host/testing/structured-agent-session-queued-message-rig.test-fixture'
import { eventually } from '../native-chat/agent-session-wire/host/testing/structured-agent-session-queued-message-rig-provider.test-fixture'
import { OrchestrationDb } from '../runtime/orchestration/db/orchestration-db'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { makeTestBot } from './bot.test-fixture'
import { assertBotGroupQueuedMessageAllowed, runtimeBotGroups } from './bot-group-runtime'
import { stopPausedBot } from './bot-pause-stop'
import { chatPaused, pausedBotChatHoldsMail, releaseHeldBotMail } from './bot-paused-mail'

const CHAT = '00000000-0000-4000-8000-0000000000a1'
const SEAT = 'bot-group-member-00000000-0000-4000-8000-0000000000b1'
const OTHER_SEAT = 'bot-group-member-00000000-0000-4000-8000-0000000000b2'
let dispose: (() => Promise<void>) | undefined

afterEach(async () => {
  vi.restoreAllMocks()
  await dispose?.()
  dispose = undefined
})

async function pausableChat() {
  const dir = mkdtempSync(join(tmpdir(), 'orca-bot-pause-dm-'))
  const bot = makeTestBot({ folderWorkspaceId: 'pip-home', chatSessionId: CHAT })
  const db = new OrchestrationDb(join(dir, 'o.db'))
  const redrive = vi.fn()
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: pause paths read only bots, db and mail redrive.
  const runtime = {
    bots: { list: () => [bot], enabled: () => true },
    getOrchestrationDb: () => db,
    redriveStructuredSessionMail: redrive
  } as unknown as OrcaRuntimeService
  const rig = await createQueuedMessageTestRig({
    sessionId: CHAT,
    agent: 'claude',
    restartable: true,
    location: {
      ...HOST_TEST_LOCATION,
      workspaceId: folderWorkspaceKey('pip-home'),
      workspaceKind: 'folder'
    },
    hostDeps: { chatPaused: (id, founding) => chatPaused(runtime, id, founding) }
  })
  setStructuredAgentSessionHost(rig.host)
  dispose = async () => {
    setStructuredAgentSessionHost(null)
    await rig.dispose()
    db.close()
    rmSync(dir, { recursive: true, force: true })
  }
  return { bot, runtime, rig, redrive }
}

it('stops the running DM turn on pause, refuses new work while keeping queued cards, and allows send after resume', async () => {
  const { bot, runtime, rig } = await pausableChat()
  await rig.workingSend()
  const queued = rig.send('then this', 'queue-if-active')
  await queued.result
  expect(rig.cancelTurn).not.toHaveBeenCalled()

  bot.paused = true
  await stopPausedBot(runtime, bot)
  expect(rig.cancelTurn).toHaveBeenCalledOnce()

  const fence = rig.store.getRecord(CHAT)!.lease.runtimeFence
  const typed = rig.send('and now this', undefined, { fence })
  expect(await typed.result).toMatchObject({
    ok: false,
    refusal: { code: 'agent_session_operation_invalid', details: { reason: 'botPaused' } }
  })
  expect(await rig.submission(typed.id, CHAT)).toBeUndefined()
  expect(await rig.resume()).toMatchObject({
    ok: false,
    refusal: { details: { reason: 'botPaused' } }
  })
  expect(await rig.drafts(CHAT)).toEqual([{ messageId: queued.id, state: 'waiting' }])

  const fields = agentSessionConversationCommandFields('compact')
  expect(
    await rig.host.conversationCommand(QUEUED_RIG_CALLER, {
      envelope: {
        sessionId: CHAT,
        clientOperationId: hostTestOperationId(),
        expectedRuntimeFence: fence,
        payloadFingerprint: computeAgentSessionPayloadFingerprint({
          method: 'agentSession.conversationCommand',
          sessionId: CHAT,
          fields
        })
      },
      command: 'compact',
      idle: true
    })
  ).toMatchObject({ ok: false, refusal: { details: { reason: 'botPaused' } } })

  bot.paused = false
  releaseHeldBotMail(runtime, bot)
  const again = rig.send('and now this', undefined, { fence })
  expect(await again.result).toMatchObject({ ok: true })
})

it('never ends a message sent right after Resume, however late the Stop completes', async () => {
  const { bot, runtime, rig } = await pausableChat()
  await rig.workingSend()
  const busy = Promise.withResolvers<void>()
  void rig.host.serialize(CHAT, () => busy.promise)

  bot.paused = true
  const stopped = stopPausedBot(runtime, bot)
  bot.paused = false
  releaseHeldBotMail(runtime, bot)
  const next = rig.workingSend({ fence: rig.store.getRecord(CHAT)!.lease.runtimeFence })
  busy.resolve()
  await stopped
  const id = await next
  expect(rig.cancelTurn).toHaveBeenCalledOnce()
  expect((await rig.submission(id))?.dispatchState).toBe('pending')
})

it('holds paused group seat mail and waiting cards without affecting sibling seats, then delivers waiting cards on Resume', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'orca-bot-pause-group-'))
  const db = new OrchestrationDb(join(dir, 'o.db'))
  const bot = makeTestBot({ id: 'scout', name: 'Scout', folderWorkspaceId: 'scout-home' })
  const other = makeTestBot({ id: 'other', name: 'Other', folderWorkspaceId: 'other-home' })
  const redrive = vi.fn()
  const runtime = {
    bots: { list: () => [bot, other], enabled: () => true },
    getOrchestrationDb: () => db,
    redriveStructuredSessionMail: redrive,
    notifyBotGroupsChanged() {},
    ensureStructuredAgentSessionHost: async () => {},
    updateFolderWorkspace: async () => {}
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: pause paths read only these runtime ports.
  const orca = runtime as unknown as OrcaRuntimeService
  const groups = runtimeBotGroups(orca)
  const group: BotGroup = {
    id: 'room-pause',
    name: 'Pause Room',
    hostId: 'local',
    revision: 1,
    folder: '/w',
    folderWorkspaceId: 'room-home',
    createdAt: 0,
    members: [
      { botId: bot.id, sessionId: SEAT },
      { botId: other.id, sessionId: OTHER_SEAT }
    ],
    replyMode: { kind: 'all' }
  }
  groups.store.put(group)

  const rig = await createQueuedMessageTestRig({
    sessionId: SEAT,
    agent: 'claude',
    restartable: true,
    hostDeps: {
      chatPaused: (id, founding) => chatPaused(orca, id, founding),
      assertQueuedMessageAllowed: (sessionId, messageId, body) =>
        assertBotGroupQueuedMessageAllowed(orca, sessionId, messageId, body)
    }
  })
  setStructuredAgentSessionHost(rig.host)
  dispose = async () => {
    setStructuredAgentSessionHost(null)
    await rig.dispose()
    db.close()
    rmSync(dir, { recursive: true, force: true })
  }

  await rig.workingSend()
  const queued = rig.send('waiting group post', 'queue-if-active')
  await queued.result
  groups.store.append({
    id: 'room-msg-queued',
    groupId: group.id,
    author: { kind: 'owner' },
    text: 'waiting group post',
    createdAt: 1,
    turns: [
      {
        operationId: queued.id,
        botId: bot.id,
        botName: bot.name,
        avatar: null,
        agent: 'claude',
        sessionId: SEAT
      }
    ]
  })

  expect(pausedBotChatHoldsMail(orca, SEAT)).toBe(false)
  expect(pausedBotChatHoldsMail(orca, OTHER_SEAT)).toBe(false)

  bot.paused = true
  await stopPausedBot(orca, bot)
  expect(rig.cancelTurn).toHaveBeenCalledOnce()
  expect(pausedBotChatHoldsMail(orca, SEAT)).toBe(true)
  expect(pausedBotChatHoldsMail(orca, OTHER_SEAT)).toBe(false)
  expect(await rig.drafts(SEAT)).toEqual([{ messageId: queued.id, state: 'waiting' }])

  bot.paused = false
  releaseHeldBotMail(orca, bot)
  expect(pausedBotChatHoldsMail(orca, SEAT)).toBe(false)
  expect(redrive).toHaveBeenCalledWith(SEAT)
  await eventually(async () => {
    expect(await rig.handoff(queued.id)).toBeDefined()
  })
})
