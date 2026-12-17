import {
  parseSquadProposal,
  SquadProposalSchema,
  type SquadManagerHistoryMessage,
  type SquadProposal
} from './squad-manager-contract'

export type SquadUiMessage = {
  id: string
  role: 'user' | 'assistant'
  /** Raw text as sent or received (assistant text may still carry the proposal fence). */
  text: string
  /** Natural-language text shown in the chat; assistant text has the proposal block stripped. */
  displayText: string
  createdAt: number
  proposal?: SquadProposal
  proposalError?: string
  /** Set when this reply's proposal was already applied; never restored as a pending card. */
  proposalApplied?: boolean
}

const FALLBACK_STORAGE_KEY = 'mini-squad:squad-manager:fallback:v1'
const APPLIED_PROPOSALS_KEY = 'mini-squad:squad-manager:applied-proposals:v1'
const FALLBACK_HISTORY_LIMIT = 60
const APPLIED_PROPOSALS_LIMIT = 200

export function readAppliedProposalIds(): Set<string> {
  try {
    const raw = localStorage.getItem(APPLIED_PROPOSALS_KEY)
    if (!raw) {
      return new Set()
    }
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) {
      return new Set()
    }
    return new Set(parsed.filter((id): id is string => typeof id === 'string'))
  } catch {
    return new Set()
  }
}

export function isSquadProposalApplied(proposalId: string): boolean {
  return readAppliedProposalIds().has(proposalId)
}

export function markSquadProposalApplied(proposalId: string): void {
  try {
    const ids = readAppliedProposalIds()
    ids.add(proposalId)
    localStorage.setItem(
      APPLIED_PROPOSALS_KEY,
      JSON.stringify([...ids].slice(-APPLIED_PROPOSALS_LIMIT))
    )
  } catch {
    // Storage can be unavailable; the backend proposalId stays idempotent regardless.
  }
}

export function createWelcomeMessage(fallback: boolean): SquadUiMessage {
  return {
    id: fallback ? 'welcome-fallback' : 'welcome',
    role: 'assistant',
    text: '',
    displayText: fallback
      ? '当前没有可用的 AI 引擎，已切换到关键词降级模式。告诉我项目目标与需要的人手，我会用内置示例模板生成一份可编辑的建队方案；仍需你确认后才会创建。'
      : '你好，我是管理员。告诉我你的项目目标和需要的人手，我会调用 AI 引擎结合项目、现有成员与角色库生成可编辑的建队方案；你确认后才会创建 Bot 并拉起项目群、绑定当前分支。',
    createdAt: Date.now()
  }
}

/** Turns a host history/stream message into UI state using the shared reply parser. */
export function uiMessageFromHistory(message: SquadManagerHistoryMessage): SquadUiMessage {
  const createdAt =
    typeof message.createdAt === 'number' && Number.isFinite(message.createdAt)
      ? message.createdAt
      : Date.now()
  if (message.role === 'user') {
    return {
      id: message.id,
      role: 'user',
      text: message.text,
      displayText: message.text,
      createdAt
    }
  }
  const parsed = parseSquadProposal(message.text)
  if (parsed.status === 'ok') {
    if (isSquadProposalApplied(parsed.proposal.proposalId)) {
      return {
        id: message.id,
        role: 'assistant',
        text: message.text,
        displayText: parsed.displayText,
        createdAt,
        proposalApplied: true
      }
    }
    return {
      id: message.id,
      role: 'assistant',
      text: message.text,
      displayText: parsed.displayText,
      createdAt,
      proposal: parsed.proposal
    }
  }
  if (parsed.status === 'invalid') {
    return {
      id: message.id,
      role: 'assistant',
      text: message.text,
      displayText: parsed.displayText,
      createdAt,
      proposalError: parsed.error
    }
  }
  const backendProposal = message.proposal
  if (backendProposal && isSquadProposalApplied(backendProposal.proposalId)) {
    return {
      id: message.id,
      role: 'assistant',
      text: message.text,
      displayText: message.displayText ?? parsed.displayText,
      createdAt,
      proposalApplied: true
    }
  }
  return {
    id: message.id,
    role: 'assistant',
    text: message.text,
    displayText: message.displayText ?? parsed.displayText,
    createdAt,
    ...(backendProposal ? { proposal: backendProposal } : {}),
    ...(message.proposalError ? { proposalError: message.proposalError } : {})
  }
}

export function lastProposalOf(messages: readonly SquadUiMessage[]): SquadProposal | null {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const proposal = messages[index]?.proposal
    if (proposal) {
      return proposal
    }
  }
  return null
}

export function readFallbackMessages(): SquadUiMessage[] {
  try {
    const raw = localStorage.getItem(FALLBACK_STORAGE_KEY)
    if (!raw) {
      return []
    }
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) {
      return []
    }
    const messages: SquadUiMessage[] = []
    for (const item of parsed) {
      if (typeof item !== 'object' || item === null) {
        continue
      }
      const record = item as Record<string, unknown>
      if (
        typeof record.id !== 'string' ||
        (record.role !== 'user' && record.role !== 'assistant') ||
        typeof record.displayText !== 'string' ||
        typeof record.createdAt !== 'number'
      ) {
        continue
      }
      const proposalResult =
        record.proposal === undefined ? null : SquadProposalSchema.safeParse(record.proposal)
      const applied =
        record.proposalApplied === true ||
        (proposalResult?.success === true && isSquadProposalApplied(proposalResult.data.proposalId))
      messages.push({
        id: record.id,
        role: record.role,
        text: typeof record.text === 'string' ? record.text : record.displayText,
        displayText: record.displayText,
        createdAt: record.createdAt,
        ...(proposalResult?.success && !applied ? { proposal: proposalResult.data } : {}),
        ...(applied ? { proposalApplied: true } : {}),
        ...(typeof record.proposalError === 'string' ? { proposalError: record.proposalError } : {})
      })
    }
    return messages.slice(-FALLBACK_HISTORY_LIMIT)
  } catch {
    return []
  }
}

export function writeFallbackMessages(messages: readonly SquadUiMessage[]): void {
  try {
    localStorage.setItem(
      FALLBACK_STORAGE_KEY,
      JSON.stringify(messages.slice(-FALLBACK_HISTORY_LIMIT))
    )
  } catch {
    // Storage can be full or unavailable; the in-memory conversation still works.
  }
}

export function clearFallbackMessages(): void {
  try {
    localStorage.removeItem(FALLBACK_STORAGE_KEY)
  } catch {
    // Ignore unavailable storage.
  }
}
