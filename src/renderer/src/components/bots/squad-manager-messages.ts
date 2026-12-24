import {
  parseSquadManagerReply,
  SquadProposalSchema,
  type SquadManagerHistoryMessage,
  type SquadProposal,
  type SquadRoleAction
} from './squad-manager-contract'

export type SquadUiMessage = {
  id: string
  role: 'user' | 'assistant'
  /** Raw text as sent or received (assistant text may still carry structured fences). */
  text: string
  /** Natural-language text shown in the chat; assistant text has structured blocks stripped. */
  displayText: string
  createdAt: number
  proposal?: SquadProposal
  proposalError?: string
  /** Set when this reply's proposal was already applied; never restored as a pending card. */
  proposalApplied?: boolean
  proposalDismissed?: boolean
  roleAction?: SquadRoleAction
  roleActionError?: string
  /** Set when this reply's role action was already applied; never restored as a pending card. */
  roleActionApplied?: boolean
  roleActionDismissed?: boolean
}

const FALLBACK_STORAGE_KEY = 'mini-squad:squad-manager:fallback:v1'
const APPLIED_PROPOSALS_KEY = 'mini-squad:squad-manager:applied-proposals:v1'
const APPLIED_ROLE_ACTIONS_KEY = 'mini-squad:squad-manager:applied-role-actions:v1'
const DISMISSED_CARDS_KEY = 'mini-squad:squad-manager:dismissed-cards:v1'
const FALLBACK_HISTORY_LIMIT = 60
const SETTLED_IDS_LIMIT = 200

function readSettledIds(key: string): Set<string> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
    return new Set(
      Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : []
    )
  } catch {
    return new Set()
  }
}

function markSettled(key: string, id: string): void {
  try {
    const ids = readSettledIds(key).add(id)
    localStorage.setItem(key, JSON.stringify([...ids].slice(-SETTLED_IDS_LIMIT)))
  } catch {
    // Storage can be unavailable; applying the same card again stays idempotent on the host.
  }
}

export function isSquadProposalApplied(proposalId: string): boolean {
  return readSettledIds(APPLIED_PROPOSALS_KEY).has(proposalId)
}

export function markSquadProposalApplied(proposalId: string): void {
  markSettled(APPLIED_PROPOSALS_KEY, proposalId)
}

export function isSquadRoleActionApplied(actionId: string): boolean {
  return readSettledIds(APPLIED_ROLE_ACTIONS_KEY).has(actionId)
}

export function markSquadRoleActionApplied(actionId: string): void {
  markSettled(APPLIED_ROLE_ACTIONS_KEY, actionId)
}

function isCardDismissed(id: string): boolean {
  return readSettledIds(DISMISSED_CARDS_KEY).has(id)
}

/** The owner cancelled this proposal or role change, so it never comes back as a pending card. */
export function markSquadCardDismissed(id: string): void {
  markSettled(DISMISSED_CARDS_KEY, id)
}

export function createWelcomeMessage(fallback: boolean): SquadUiMessage {
  return {
    id: fallback ? 'welcome-fallback' : 'welcome',
    role: 'assistant',
    text: '',
    displayText: fallback
      ? '当前没有可用的 AI 引擎，已切换到关键词降级模式。告诉我项目目标与需要的人手，我会用内置示例模板生成一份可编辑的建队方案；仍需你确认后才会创建。'
      : '你好，我是管理员。你可以让我新建/修改/删除全局角色模板，也可以告诉我项目目标和需要的人手，我会结合项目、现有成员与角色库生成可编辑的确认卡片；你确认后才会保存或拉起项目群。',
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
  const parsed = parseSquadManagerReply(message.text)
  // The host mints the card's id; the block in the text still carries the model's own.
  const proposal = message.proposal ?? parsed.proposal
  const proposalError =
    parsed.proposalError ?? (parsed.proposal ? undefined : message.proposalError)
  const proposalApplied = proposal ? isSquadProposalApplied(proposal.proposalId) : false
  const proposalDismissed =
    proposal !== undefined && !proposalApplied && isCardDismissed(proposal.proposalId)

  const roleAction = message.roleAction ?? parsed.roleAction
  const roleActionError =
    parsed.roleActionError ?? (parsed.roleAction ? undefined : message.roleActionError)
  const roleActionApplied = roleAction ? isSquadRoleActionApplied(roleAction.actionId) : false
  const roleActionDismissed =
    roleAction !== undefined && !roleActionApplied && isCardDismissed(roleAction.actionId)

  return {
    id: message.id,
    role: 'assistant',
    text: message.text,
    displayText: parsed.displayText || message.displayText || '',
    createdAt,
    ...(proposal && !proposalApplied && !proposalDismissed ? { proposal } : {}),
    ...(proposalApplied ? { proposalApplied: true } : {}),
    ...(proposalDismissed ? { proposalDismissed: true } : {}),
    ...(proposalError ? { proposalError } : {}),
    ...(roleAction && !roleActionApplied && !roleActionDismissed ? { roleAction } : {}),
    ...(roleActionApplied ? { roleActionApplied: true } : {}),
    ...(roleActionDismissed ? { roleActionDismissed: true } : {}),
    ...(roleActionError ? { roleActionError } : {})
  }
}

/** The newest proposal while it still waits; a settled one never uncovers an older draft. */
export function lastProposalOf(messages: readonly SquadUiMessage[]): SquadProposal | null {
  return (
    messages.findLast(
      (message) => message.proposal || message.proposalApplied || message.proposalDismissed
    )?.proposal ?? null
  )
}

export function lastRoleActionOf(messages: readonly SquadUiMessage[]): SquadRoleAction | null {
  return (
    messages.findLast(
      (message) => message.roleAction || message.roleActionApplied || message.roleActionDismissed
    )?.roleAction ?? null
  )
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
      const dismissed =
        !applied &&
        (record.proposalDismissed === true ||
          (proposalResult?.success === true && isCardDismissed(proposalResult.data.proposalId)))
      messages.push({
        id: record.id,
        role: record.role,
        text: typeof record.text === 'string' ? record.text : record.displayText,
        displayText: record.displayText,
        createdAt: record.createdAt,
        ...(proposalResult?.success && !applied && !dismissed
          ? { proposal: proposalResult.data }
          : {}),
        ...(applied ? { proposalApplied: true } : {}),
        ...(dismissed ? { proposalDismissed: true } : {}),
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
