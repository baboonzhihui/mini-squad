// System-level Squad manager session: status, persistent transcript and answering its owner.
import type { BotAgent } from '../../shared/bot-types'
import { sameBotAgentSetup } from '../../shared/bots/bot-agent-setup'
import type {
  SquadManagerHistory,
  SquadManagerImage,
  SquadManagerStatus,
  SquadManagerStreamFrame
} from '../../shared/bots/squad-manager'
import { parseSquadManagerReply } from '../../shared/bots/squad-manager-reply'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { runtimeBotChats } from '../bots/bot-chat-session'
import { syncBotHomePermission } from '../bots/bot-home-permission-sync'
import { syncBotLaunchOptions } from '../bots/bot-launch-sync'
import { requireStructuredHost } from '../bots/bot-structured-host'
import {
  defaultSquadManagerHistoryStore,
  squadManagerReplyMessage,
  unheardIn,
  type SquadManagerHistoryStore
} from './squad-manager-history'
import { getAgentSessionAttachmentStore } from '../native-chat/agent-session-attachments/agent-session-attachment-store-registry'
import { keepSquadManagerImages } from './squad-manager-attachments'
import { buildSquadManagerSystemPrompt, formatSquadManagerUserTurn } from './squad-manager-prompt'
import { engineModelsReader, withCardModels } from './squad-manager-card-models'
import { withCardIds } from './squad-manager-card-names'
import { keepSquadMemory } from './squad-manager-memory'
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
import { liveSquadManagerTurn, openSquadManagerTurn } from './squad-manager-live-turn'
import { publicSquadErrorText } from './squad-public-error'
import { squadRolesToBots } from './squad-roles-to-bots'
import type { SquadManagerSendParams } from '../../shared/rpc-contract/squad-params'

export type SquadManagerOptions = {
  /** This computer's own window sent, so attached images are files here to copy in. */
  local?: boolean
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
  const converted = await squadRolesToBots(runtime).catch(() => null)
  // Bots deleted since are not news any more.
  const names = new Set(runtime.bots.list().map((bot) => bot.name))
  const created = converted?.created.filter((name) => names.has(name)) ?? []
  const templatesConverted =
    converted && (created.length > 0 || converted.kept.length > 0)
      ? { ...converted, created }
      : null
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
    folderWorkspaceId: existing?.folderWorkspaceId ?? null,
    ...(templatesConverted ? { templatesConverted } : {})
  }
}

export async function readSquadManagerHistory(
  runtime: OrcaRuntimeService,
  options: SquadManagerOptions = {}
): Promise<SquadManagerHistory> {
  const history = options.historyStore ?? defaultSquadManagerHistoryStore()
  const existing = runtime.bots.systemBot(SQUAD_MANAGER_SYSTEM_ROLE)
  const live = liveSquadManagerTurn(runtime)
  return {
    sessionId: existing?.chatSessionId ?? null,
    agent: existing?.agent ?? null,
    ...(existing?.launch ? { launch: existing.launch } : {}),
    messages: await history.load(),
    ...(live ? { answering: live.prompt } : {})
  }
}

/** Starts the manager on a fresh engine session once nothing is being answered. The page's messages
 *  stay; its next answer is told the recent ones, and MEMORY.md carries the rest. */
export function renewSquadManagerSession(runtime: OrcaRuntimeService): Promise<void> {
  return serializeForRuntime(runtime, async () => {
    const bot = runtime.bots.systemBot(SQUAD_MANAGER_SYSTEM_ROLE)
    if (bot?.chatSessionId && !liveSquadManagerTurn(runtime)) {
      await runtimeBotChats(runtime).reset(bot.id, 'owner')
    }
  })
}

/** Answers a message. Closing the page only stops watching; `stopSquadManagerTurns` stops the answer. */
export async function sendSquadManagerMessage(
  runtime: OrcaRuntimeService,
  params: SquadManagerSendParams,
  emit: (frame: SquadManagerStreamFrame) => void,
  signal?: AbortSignal,
  options: SquadManagerOptions = {}
): Promise<void> {
  const turn = openSquadManagerTurn(runtime, params.text)
  const watching = turn.watch(emit, signal)
  const answering = serializeForRuntime(runtime, () =>
    answerSquadManagerMessage(runtime, params, turn.emit, turn.stop.signal, options)
  ).finally(turn.close)
  await Promise.all([watching, answering])
}

async function answerSquadManagerMessage(
  runtime: OrcaRuntimeService,
  params: SquadManagerSendParams,
  emit: (frame: SquadManagerStreamFrame) => void,
  signal: AbortSignal,
  options: SquadManagerOptions
): Promise<void> {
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
      message: `打开对话失败：${publicSquadErrorText(error)}`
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
  let images: SquadManagerImage[] = []
  try {
    if (params.images?.length) {
      // The attachment store opens with the chat host.
      await requireStructuredHost(runtime)
    }
    images = await keepSquadManagerImages(
      getAgentSessionAttachmentStore(),
      params.images ?? [],
      options.local === true
    )
  } catch (error) {
    emit({ type: 'error', code: 'send_failed', message: publicSquadErrorText(error) })
    return
  }
  const history = options.historyStore ?? defaultSquadManagerHistoryStore()
  const earlier = await history.fileQuestion(params.text, images)
  const talk = [...earlier.slice(-2).map((message) => message.text), params.text].join('\n')
  const context = await collectSquadManagerPromptContext(runtime, engines, talk)
  await writeSquadManagerSoul(bot, buildSquadManagerSystemPrompt())
  const chats = runtimeBotChats(runtime)
  const host = await requireStructuredHost(runtime)
  /** Null when the session itself can't take the message, which a fresh one may. */
  const answerIn = async (open: () => Promise<string>, last: boolean) => {
    let sessionId: string
    try {
      sessionId = await open()
      await syncBotHomePermission(runtime, bot.id)
    } catch (error) {
      if (!last) {
        console.warn('[squad-manager] could not open the session; starting a new one:', error)
        return null
      }
      emit({
        type: 'error',
        code: 'send_failed',
        message: `打开对话失败：${publicSquadErrorText(error)}`
      })
      return { ok: false as const }
    }
    emit({ type: 'start', sessionId, agent: bot.agent })
    const result = await runSquadManagerTurn({
      host,
      chats,
      bot,
      sessionId,
      turnText: formatSquadManagerUserTurn(
        params.text,
        context,
        engineChanged ? earlier : unheardIn({ id: sessionId, agent }, earlier),
        images.map((image) => image.name)
      ),
      images,
      emit,
      signal
    })
    if (result.ok) {
      return { ok: true as const, sessionId, text: result.replyText }
    }
    if (!last && result.frame.type === 'error' && result.frame.code === 'send_failed') {
      return null
    }
    emit(result.frame)
    return { ok: false as const }
  }
  const answer =
    (await answerIn(() => chats.ensure(bot.id, 'owner'), false)) ??
    (await answerIn(() => chats.reset(bot.id, 'owner'), true))
  if (!answer?.ok) {
    return
  }
  const bots = runtime.bots.list()
  const reply = await withCardModels(
    withCardIds(parseSquadManagerReply(answer.text), bots, runtime.listProjects()),
    bots,
    engineModelsReader(runtime)
  )
  const memory = reply.memory && (await keepSquadMemory(runtime, bot, reply.memory))
  const assistantMessage = squadManagerReplyMessage(
    { id: answer.sessionId, agent: bot.agent },
    answer.text,
    { ...reply, memory }
  )
  await history.append(assistantMessage)
  emit({ type: 'done', sessionId: answer.sessionId, agent: bot.agent, message: assistantMessage })
}
