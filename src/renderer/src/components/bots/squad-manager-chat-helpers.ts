import { toast } from 'sonner'
import type { BotAgent } from '../../../../shared/bot-types'
import {
  fetchSquadManagerHistory,
  fetchSquadManagerStatus,
  resetSquadManagerSession,
  type SquadManagerHistory,
  type SquadManagerStatus,
  type SquadProposal
} from './squad-manager-contract'
import { sanitizeSquadMessage, squadManagerErrorMessage } from './squad-manager-errors'
import {
  clearFallbackMessages,
  createWelcomeMessage,
  lastProposalOf,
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

export function fallbackBannerText(detail: string | null | undefined): string {
  const cleaned = detail ? sanitizeSquadMessage(detail) : ''
  return cleaned
    ? `当前无法使用 AI 管理员（${cleaned}）。已降级为关键词匹配模式，生成的是示例方案，仍需你确认后才会创建。`
    : '当前无可用 AI 引擎或未登录。已降级为关键词匹配模式，生成的是示例方案，仍需你确认后才会创建。'
}

export function interpretBootstrap(
  status: SquadManagerStatus,
  history: SquadManagerHistory
): {
  available: boolean
  fallbackReason: string | null
  engine: BotAgent | null
  messages: SquadUiMessage[]
  lastProposal: SquadProposal | null
} {
  const agents = status.agents ?? []
  const engine = status.engine ?? status.defaultAgent ?? agents[0] ?? null
  if (!status.available) {
    return {
      available: false,
      fallbackReason: fallbackBannerText(status.message),
      engine,
      messages: [],
      lastProposal: null
    }
  }
  const loaded = history.messages.map(uiMessageFromHistory)
  const messages = loaded.length > 0 ? loaded : [createWelcomeMessage(false)]
  return {
    available: true,
    fallbackReason: null,
    engine,
    messages,
    lastProposal: lastProposalOf(messages)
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
      status: SquadManagerStatus
      fallbackReason: string | null
    }

export async function requestNewSquadManagerSession(options: {
  engine: BotAgent | null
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
    const result = await resetSquadManagerSession(options.engine ?? undefined)
    const boot = interpretBootstrap(result.status, { sessionId: null, agent: null, messages: [] })
    return {
      kind: 'session',
      agent: result.agent ?? result.status.engine ?? options.engine,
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
