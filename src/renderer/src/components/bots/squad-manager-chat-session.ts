import { toast } from 'sonner'
import { isBotAgent, type Bot, type BotAgent } from '../../../../shared/bot-types'
import { buildFallbackSquadProposal } from './squad-manager-model'
import { BotLaunchSchema, type BotLaunch } from '../../../../shared/bots/bot-launch'
import {
  fetchSquadManagerHistory,
  fetchSquadManagerStatus,
  resetSquadManagerSession,
  type SquadManagerHistory,
  type SquadManagerStatus,
  type SquadProposal,
  type SquadRoleAction
} from './squad-manager-contract'
import { sanitizeSquadMessage, squadManagerErrorMessage } from './squad-manager-errors'
import {
  clearFallbackMessages,
  createWelcomeMessage,
  lastProposalOf,
  lastRoleActionOf,
  readFallbackMessages,
  uiMessageFromHistory,
  writeFallbackMessages,
  type SquadUiMessage
} from './squad-manager-messages'

export type SendErrorState = {
  code?: string
  message: string
  prompt: string
}

export function nextUiMessageId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
}

export function createUserUiMessage(text: string): SquadUiMessage {
  return {
    id: nextUiMessageId('u'),
    role: 'user',
    text,
    displayText: text,
    createdAt: Date.now()
  }
}

export function fallbackBannerText(detail: string | null | undefined): string {
  const cleaned = detail ? sanitizeSquadMessage(detail) : ''
  return cleaned
    ? `当前无法使用 AI 管理员（${cleaned}）。已降级为关键词匹配模式，生成的是示例方案，仍需你确认后才会创建。`
    : '当前无可用 AI 引擎或未登录。已降级为关键词匹配模式，生成的是示例方案，仍需你确认后才会创建。'
}

const MANAGER_AGENT_SETUP_STORAGE_KEY = 'mini-squad:manager-agent-setup:v1'

export type ManagerAgentSetup = {
  agent: BotAgent
  launch?: BotLaunch
}

export function resolveManagerLaunchParam(
  serverSetup: { agent: BotAgent | null; launch?: BotLaunch },
  agent: BotAgent | null,
  currentLaunch: BotLaunch | undefined
): BotLaunch | null | undefined {
  if (currentLaunch !== undefined) {
    return currentLaunch
  }
  return agent !== null && serverSetup.agent === agent && serverSetup.launch !== undefined
    ? null
    : undefined
}

export function pickInitialManagerSetup(
  agents: readonly BotAgent[],
  fallbackEngine: BotAgent | null,
  fallbackLaunch: BotLaunch | undefined
): { engine: BotAgent | null; launch: BotLaunch | undefined } {
  const draft = readManagerAgentSetupDraft()
  if (draft && agents.includes(draft.agent)) {
    return { engine: draft.agent, launch: draft.launch }
  }
  return { engine: fallbackEngine, launch: fallbackLaunch }
}

export function readManagerAgentSetupDraft(): ManagerAgentSetup | null {
  try {
    const raw = localStorage.getItem(MANAGER_AGENT_SETUP_STORAGE_KEY)
    if (!raw) {
      return null
    }
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') {
      return null
    }
    const record = parsed as Record<string, unknown>
    if (typeof record.agent !== 'string' || !isBotAgent(record.agent)) {
      return null
    }
    const launch =
      record.launch !== undefined ? BotLaunchSchema.safeParse(record.launch) : undefined
    return launch?.success ? { agent: record.agent, launch: launch.data } : { agent: record.agent }
  } catch {
    return null
  }
}

export function writeManagerAgentSetupDraft(setup: ManagerAgentSetup): void {
  try {
    localStorage.setItem(
      MANAGER_AGENT_SETUP_STORAGE_KEY,
      JSON.stringify({ agent: setup.agent, ...(setup.launch ? { launch: setup.launch } : {}) })
    )
  } catch {
    // Ignore storage quota/access errors.
  }
}

export function applyFallbackPrompt(args: {
  prompt: string
  defaultProjectId: string
  existingBots: readonly Bot[]
  appendUser: boolean
  setMessages: (updater: (previous: SquadUiMessage[]) => SquadUiMessage[]) => void
  onProposal: (proposal: SquadProposal) => void
  clearError: () => void
}): void {
  const proposal = buildFallbackSquadProposal({
    prompt: args.prompt,
    defaultProjectId: args.defaultProjectId,
    existingBots: args.existingBots
  })
  const turn = buildFallbackTurn({ text: args.prompt, proposal })
  args.setMessages((prev) => appendFallbackTurn(prev, turn, args.appendUser))
  args.onProposal(turn.proposal)
  args.clearError()
}

export function interpretBootstrap(
  status: SquadManagerStatus,
  history: SquadManagerHistory
): {
  available: boolean
  fallbackReason: string | null
  engine: BotAgent | null
  launch: BotLaunch | undefined
  messages: SquadUiMessage[]
  lastProposal: SquadProposal | null
  lastRoleAction: SquadRoleAction | null
  answering: string | null
  unanswered: string | null
} {
  const engine = status.engine ?? status.defaultAgent ?? status.agents?.[0] ?? null
  const launch =
    engine !== null && status.engine === engine
      ? (status.launch ?? (history.agent === engine ? history.launch : undefined))
      : undefined
  if (!status.available) {
    return {
      available: false,
      fallbackReason: fallbackBannerText(status.message),
      engine,
      launch,
      messages: [],
      lastProposal: null,
      lastRoleAction: null,
      answering: null,
      unanswered: null
    }
  }
  const loaded = history.messages.map(uiMessageFromHistory)
  const answering = history.answering ?? null
  const last = loaded.at(-1)
  if (answering !== null && (last?.role !== 'user' || last.text !== answering)) {
    loaded.push(createUserUiMessage(answering))
  }
  const messages = loaded.length > 0 ? loaded : [createWelcomeMessage(false)]
  return {
    available: true,
    fallbackReason: null,
    engine,
    launch,
    messages,
    lastProposal: lastProposalOf(messages),
    lastRoleAction: lastRoleActionOf(messages),
    answering,
    unanswered: answering === null && last?.role === 'user' ? last.text : null
  }
}

export type FallbackTurn = {
  proposal: SquadProposal
  assistantText: string
  userMessage: SquadUiMessage
  assistantMessage: SquadUiMessage
}

export function buildFallbackTurn({
  text,
  proposal
}: {
  text: string
  proposal: SquadProposal
}): FallbackTurn {
  const now = Date.now()
  const selectedCount = proposal.members.filter((member) => member.selected).length
  const assistantMessage: SquadUiMessage = {
    id: nextUiMessageId('fallback-a'),
    role: 'assistant',
    text: '',
    displayText: `已根据关键词降级模式生成示例建队方案（共 ${selectedCount} 名选中成员）。请检查并编辑后确认创建；本模式不会自动执行任何创建操作。`,
    createdAt: now + 1,
    proposal
  }
  const userMessage: SquadUiMessage = {
    id: nextUiMessageId('fallback-u'),
    role: 'user',
    text,
    displayText: text,
    createdAt: now
  }
  return {
    proposal,
    assistantText: assistantMessage.displayText,
    userMessage,
    assistantMessage
  }
}

export async function fetchSquadManagerBootstrap(): Promise<{
  status: SquadManagerStatus
  boot: ReturnType<typeof interpretBootstrap>
}> {
  const [status, history] = await Promise.all([
    fetchSquadManagerStatus(),
    fetchSquadManagerHistory()
  ])
  return { status, boot: interpretBootstrap(status, history) }
}

export function restoreFallbackMessages(): {
  messages: SquadUiMessage[]
  lastProposal: SquadProposal | null
} {
  const stored = readFallbackMessages()
  if (stored.length === 0) {
    return { messages: [createWelcomeMessage(true)], lastProposal: null }
  }
  return { messages: stored, lastProposal: lastProposalOf(stored) }
}

export function appendFallbackTurn(
  previous: SquadUiMessage[],
  turn: FallbackTurn,
  appendUser: boolean
): SquadUiMessage[] {
  const next = [...(appendUser ? [...previous, turn.userMessage] : previous), turn.assistantMessage]
  writeFallbackMessages(next)
  return next
}

export type NewSquadManagerSessionResult =
  | { kind: 'fallback' }
  | { kind: 'error' }
  | {
      kind: 'session'
      agent: BotAgent | null
      launch: BotLaunch | undefined
      status: SquadManagerStatus
      fallbackReason: string | null
    }

export async function requestNewSquadManagerSession(options: {
  engine: BotAgent | null
  launch?: BotLaunch | null
  fallbackReason: string | null
  sending: boolean
  cancelSending: () => void
}): Promise<NewSquadManagerSessionResult> {
  if (options.fallbackReason) {
    if (options.sending) {
      options.cancelSending()
    }
    clearFallbackMessages()
    return { kind: 'fallback' }
  }
  try {
    const result = await resetSquadManagerSession(options.engine ?? undefined, options.launch)
    const boot = interpretBootstrap(result.status, { sessionId: null, agent: null, messages: [] })
    return {
      kind: 'session',
      agent: result.agent ?? result.status.engine ?? options.engine,
      launch: result.launch ?? result.status.launch,
      status: result.status,
      fallbackReason: result.status.available ? null : (boot.fallbackReason ?? '')
    }
  } catch (err) {
    toast.error(squadManagerErrorMessage(err))
    return { kind: 'error' }
  }
}

export function resolveSendFailure(
  code: string | null,
  rawMessage: string,
  prompt: string
): { kind: 'fallback'; fallbackReason: string } | { kind: 'error'; error: SendErrorState } {
  const message = rawMessage ? sanitizeSquadMessage(rawMessage) : ''
  if (code === 'no_engine' || code === 'bots_disabled') {
    return { kind: 'fallback', fallbackReason: fallbackBannerText(message) }
  }
  if (code === 'cancelled') {
    return {
      kind: 'error',
      error: { code: 'cancelled', message: message || '已取消本次生成', prompt }
    }
  }
  return {
    kind: 'error',
    error: { ...(code ? { code } : {}), message: message || '发送失败，请重试', prompt }
  }
}
