// System-level Squad manager session: status, persistent transcript, reset and send orchestration.
import { randomUUID } from 'node:crypto'
import type { BotAgent } from '../../shared/bot-types'
import type { BotLaunch } from '../../shared/bots/bot-launch'
import { sameBotAgentSetup } from '../../shared/bots/bot-agent-setup'
import type {
  SquadManagerHistory,
  SquadManagerHistoryMessage,
  SquadManagerStatus,
  SquadManagerStreamFrame
} from '../../shared/bots/squad-manager'
import { parseSquadManagerReply } from '../../shared/bots/squad-manager-reply'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { runtimeBotChats } from '../bots/bot-chat-session'
import { syncBotHomePermission } from '../bots/bot-home-permission-sync'
import { syncBotLaunchOptions } from '../bots/bot-launch-sync'
import { requireStructuredHost } from '../bots/bot-structured-host'
import { defaultSquadRoleLibrary, type SquadRoleLibrary } from './squad-role-library'
import {
  defaultSquadManagerHistoryStore,
  type SquadManagerHistoryStore
} from './squad-manager-history'
import { buildSquadManagerSystemPrompt, formatSquadManagerUserTurn } from './squad-manager-prompt'
import { collectSquadManagerPromptContext } from './squad-manager-context'
import {
  SQUAD_MANAGER_SYSTEM_ROLE,
  ensureSquadManagerBot,
  pickSquadManagerEngine,
  resolveSquadManagerEngines,
  squadManagerUnavailableMessage,
  writeSquadManagerSoul
} from './squad-manager-session'
import { runSquadManagerTurn } from './squad-manager-stream'
import { publicSquadErrorText } from './squad-public-error'
import type {
  SquadManagerResetParams,
  SquadManagerSendParams
} from '../../shared/rpc-contract/squad-params'

export type SquadManagerOptions = {
  roleLibrary?: SquadRoleLibrary
  historyStore?: SquadManagerHistoryStore
}

const managerQueues = new WeakMap<OrcaRuntimeService, Promise<void>>()

function serializeForRuntime<T>(runtime: OrcaRuntimeService, work: () => Promise<T>): Promise<T> {
  const previous = managerQueues.get(runtime) ?? Promise.resolve()
  const run = previous.then(work, work)
  managerQueues.set(
    runtime,
    run.then(
      () => undefined,
      () => undefined
    )
  )
  return run
}

export async function readSquadManagerStatus(
  runtime: OrcaRuntimeService
): Promise<SquadManagerStatus> {
  const botsEnabled = runtime.bots.enabled()
  const engines = await resolveSquadManagerEngines(runtime).catch(() => ({
    agents: [] as BotAgent[],
    defaultAgent: null,
    unavailable: {}
  }))
  const existing = runtime.bots.systemBot(SQUAD_MANAGER_SYSTEM_ROLE)
  const available = botsEnabled && engines.agents.length > 0
  const reason: SquadManagerStatus['reason'] = !botsEnabled
    ? 'bots_disabled'
    : engines.agents.length === 0
      ? 'no_engine'
      : null
  const engine =
    existing?.agent && engines.agents.includes(existing.agent)
      ? existing.agent
      : engines.defaultAgent
  return {
    available,
    reason,
    message: available ? null : squadManagerUnavailableMessage(reason, botsEnabled),
    engine: engine ?? null,
    ...(existing?.agent === engine && existing.launch ? { launch: existing.launch } : {}),
    agents: engines.agents,
    defaultAgent: engines.defaultAgent,
    unavailable: engines.unavailable,
    sessionId: existing?.chatSessionId ?? null,
    folderWorkspaceId: existing?.folderWorkspaceId ?? null
  }
}

export async function readSquadManagerHistory(
  runtime: OrcaRuntimeService,
  options: SquadManagerOptions = {}
): Promise<SquadManagerHistory> {
  const history = options.historyStore ?? defaultSquadManagerHistoryStore()
  const existing = runtime.bots.systemBot(SQUAD_MANAGER_SYSTEM_ROLE)
  return {
    sessionId: existing?.chatSessionId ?? null,
    agent: existing?.agent ?? null,
    ...(existing?.launch ? { launch: existing.launch } : {}),
    messages: await history.load()
  }
}

export async function resetSquadManagerConversation(
  runtime: OrcaRuntimeService,
  params: SquadManagerResetParams = {},
  options: SquadManagerOptions = {}
): Promise<{
  sessionId: string
  agent: BotAgent
  launch?: BotLaunch
  status: SquadManagerStatus
}> {
  return serializeForRuntime(runtime, async () => {
    if (!runtime.bots.enabled()) {
      throw new Error(squadManagerUnavailableMessage('bots_disabled', false))
    }
    let engines
    try {
      engines = await resolveSquadManagerEngines(runtime)
    } catch {
      throw new Error('检测可用 AI 引擎失败，请稍后重试')
    }
    if (engines.agents.length === 0) {
      throw new Error(squadManagerUnavailableMessage('no_engine', true))
    }
    const existing = runtime.bots.systemBot(SQUAD_MANAGER_SYSTEM_ROLE)
    const agent = pickSquadManagerEngine(engines, params?.agent, existing)
    if (!agent) {
      throw new Error(
        `AI 引擎 ${params?.agent ?? ''} 当前不可用，可用引擎：${engines.agents.join(', ')}`
      )
    }
    let bot
    try {
      bot = await ensureSquadManagerBot(runtime, agent, existing, params?.launch)
    } catch (error) {
      throw new Error(`初始化管理员会话失败：${publicSquadErrorText(error)}`)
    }
    const context = await collectSquadManagerPromptContext(
      runtime,
      engines,
      options.roleLibrary ?? defaultSquadRoleLibrary()
    )
    await writeSquadManagerSoul(bot, buildSquadManagerSystemPrompt(context))
    const history = options.historyStore ?? defaultSquadManagerHistoryStore()
    await history.clear()
    let sessionId: string
    try {
      sessionId = await runtimeBotChats(runtime).reset(bot.id, 'owner')
    } catch (error) {
      throw new Error(`开启管理员新会话失败：${publicSquadErrorText(error)}`)
    }
    return {
      sessionId,
      agent: bot.agent,
      ...(bot.launch ? { launch: bot.launch } : {}),
      status: await readSquadManagerStatus(runtime)
    }
  })
}

export async function sendSquadManagerMessage(
  runtime: OrcaRuntimeService,
  params: SquadManagerSendParams,
  emit: (frame: SquadManagerStreamFrame) => void,
  signal?: AbortSignal,
  options: SquadManagerOptions = {}
): Promise<void> {
  return serializeForRuntime(runtime, async () => {
    if (!runtime.bots.enabled()) {
      emit({
        type: 'error',
        code: 'bots_disabled',
        message: squadManagerUnavailableMessage('bots_disabled', false)
      })
      return
    }
    let engines
    try {
      engines = await resolveSquadManagerEngines(runtime)
    } catch {
      emit({
        type: 'error',
        code: 'no_engine',
        message: '检测可用 AI 引擎失败，请稍后重试'
      })
      return
    }
    if (engines.agents.length === 0) {
      emit({
        type: 'error',
        code: 'no_engine',
        message: squadManagerUnavailableMessage('no_engine', true)
      })
      return
    }
    const existing = runtime.bots.systemBot(SQUAD_MANAGER_SYSTEM_ROLE)
    const agent = pickSquadManagerEngine(engines, params.agent, existing)
    if (!agent) {
      emit({
        type: 'error',
        code: 'no_engine',
        message: `AI 引擎 ${params.agent ?? ''} 当前不可用，可用引擎：${engines.agents.join(', ')}`
      })
      return
    }
    const engineChanged = Boolean(existing && existing.agent !== agent)
    const priorSetup = existing
      ? { agent: existing.agent, ...(existing.launch ? { launch: existing.launch } : {}) }
      : null
    let bot
    try {
      bot = await ensureSquadManagerBot(runtime, agent, existing, params.launch)
    } catch (error) {
      emit({
        type: 'error',
        code: 'send_failed',
        message: `初始化管理员会话失败：${publicSquadErrorText(error)}`
      })
      return
    }
    if (
      priorSetup &&
      !engineChanged &&
      !sameBotAgentSetup(priorSetup, {
        agent: bot.agent,
        ...(bot.launch ? { launch: bot.launch } : {})
      })
    ) {
      await syncBotLaunchOptions(runtime, bot.id, bot.agent, priorSetup)
    }
    const history = options.historyStore ?? defaultSquadManagerHistoryStore()
    if (engineChanged) {
      await history.clear()
    }
    const context = await collectSquadManagerPromptContext(
      runtime,
      engines,
      options.roleLibrary ?? defaultSquadRoleLibrary()
    )
    await writeSquadManagerSoul(bot, buildSquadManagerSystemPrompt(context))
    const chats = runtimeBotChats(runtime)
    let sessionId: string
    try {
      sessionId = await chats.ensure(bot.id, 'owner')
    } catch (error) {
      emit({
        type: 'error',
        code: 'send_failed',
        message: `初始化管理员会话失败：${publicSquadErrorText(error)}`
      })
      return
    }
    await syncBotHomePermission(runtime, bot.id)
    emit({ type: 'start', sessionId, agent: bot.agent })
    const userCreatedAt = Date.now()
    const host = await requireStructuredHost(runtime)
    const result = await runSquadManagerTurn({
      host,
      chats,
      bot,
      sessionId,
      turnText: formatSquadManagerUserTurn(params.text, context),
      emit,
      signal
    })
    if (!result.ok) {
      emit(result.frame)
      return
    }
    const parsed = parseSquadManagerReply(result.replyText)
    const assistantMessage: SquadManagerHistoryMessage = {
      id: randomUUID(),
      role: 'assistant',
      text: result.replyText,
      createdAt: Date.now(),
      displayText: parsed.displayText,
      ...(parsed.proposal ? { proposal: parsed.proposal } : {}),
      ...(parsed.proposalError ? { proposalError: parsed.proposalError } : {}),
      ...(parsed.roleAction ? { roleAction: parsed.roleAction } : {}),
      ...(parsed.roleActionError ? { roleActionError: parsed.roleActionError } : {})
    }
    await history.appendMany([
      { id: randomUUID(), role: 'user', text: params.text, createdAt: userCreatedAt },
      assistantMessage
    ])
    emit({ type: 'done', sessionId, agent: bot.agent, message: assistantMessage })
  })
}
