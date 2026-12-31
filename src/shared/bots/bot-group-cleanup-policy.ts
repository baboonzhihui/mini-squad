export const BOT_GROUP_CLEANUP_DAY_MS = 24 * 60 * 60 * 1000
export const BOT_GROUP_CLEANUP_MIN_DAYS = 1
export const BOT_GROUP_CLEANUP_MAX_DAYS = 3650
export const BOT_GROUP_CLEANUP_DEFAULT_DAYS = 7

export type BotGroupCleanupRulePolicy = {
  enabled: boolean
  afterDays: number
}

export type BotGroupCleanupPolicy = {
  autoArchive: BotGroupCleanupRulePolicy
  autoDelete: BotGroupCleanupRulePolicy
}

export type BotGroupCleanupPolicySettings = {
  groupCleanupPolicy?: BotGroupCleanupPolicy
}

export type BotGroupCleanupKeepReason =
  | 'kept'
  | 'disabled'
  | 'active-members'
  | 'unanswered-questions'
  | 'unknown-activity'
  | 'unknown-archived-at'
  | 'not-due'

export type BotGroupCleanupInput = {
  now: number
  policy: BotGroupCleanupPolicy
  archivedAt?: number | null
  keepFromCleanup?: boolean | null
  lastActivityAt?: number | null
  archiveTimerResetAt?: number | null
  hasUnansweredQuestions: boolean
  hasActiveMembers: boolean
}

export type BotGroupCleanupDecision =
  | { action: 'keep'; reason: BotGroupCleanupKeepReason }
  | { action: 'archive'; baseAt: number; dueAt: number }
  | { action: 'delete'; baseAt: number; dueAt: number }

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isValidTimestamp(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
}

function normalizeDays(value: unknown, fallback: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return fallback
  }
  return Math.min(
    BOT_GROUP_CLEANUP_MAX_DAYS,
    Math.max(BOT_GROUP_CLEANUP_MIN_DAYS, Math.round(value))
  )
}

function normalizeRule(
  value: unknown,
  fallback: BotGroupCleanupRulePolicy
): BotGroupCleanupRulePolicy {
  if (!isRecord(value)) {
    return { ...fallback }
  }
  return {
    enabled: typeof value.enabled === 'boolean' ? value.enabled : fallback.enabled,
    afterDays: normalizeDays(value.afterDays, fallback.afterDays)
  }
}

export function getDefaultBotGroupCleanupPolicy(): BotGroupCleanupPolicy {
  return {
    autoArchive: { enabled: true, afterDays: BOT_GROUP_CLEANUP_DEFAULT_DAYS },
    autoDelete: { enabled: true, afterDays: BOT_GROUP_CLEANUP_DEFAULT_DAYS }
  }
}

export function normalizeBotGroupCleanupPolicy(value: unknown): BotGroupCleanupPolicy {
  const defaults = getDefaultBotGroupCleanupPolicy()
  if (!isRecord(value)) {
    return defaults
  }
  return {
    autoArchive: normalizeRule(value.autoArchive, defaults.autoArchive),
    autoDelete: normalizeRule(value.autoDelete, defaults.autoDelete)
  }
}

export function mergeBotGroupCleanupPolicyInput(
  existing: BotGroupCleanupPolicy | undefined,
  incoming: unknown
): BotGroupCleanupPolicy {
  const base = existing
    ? normalizeBotGroupCleanupPolicy(existing)
    : getDefaultBotGroupCleanupPolicy()
  if (!isRecord(incoming)) {
    return base
  }
  return {
    autoArchive: Object.hasOwn(incoming, 'autoArchive')
      ? normalizeRule(incoming.autoArchive, base.autoArchive)
      : base.autoArchive,
    autoDelete: Object.hasOwn(incoming, 'autoDelete')
      ? normalizeRule(incoming.autoDelete, base.autoDelete)
      : base.autoDelete
  }
}

function resolveBaseAt(
  input: Pick<BotGroupCleanupInput, 'archivedAt' | 'lastActivityAt' | 'archiveTimerResetAt'>
):
  | { ok: true; baseAt: number; archived: boolean }
  | { ok: false; reason: BotGroupCleanupKeepReason } {
  const hasArchivedAt = input.archivedAt !== undefined && input.archivedAt !== null
  if (hasArchivedAt && !isValidTimestamp(input.archivedAt)) {
    return { ok: false, reason: 'unknown-archived-at' }
  }
  if (!isValidTimestamp(input.lastActivityAt)) {
    return { ok: false, reason: 'unknown-activity' }
  }
  const hasReset = input.archiveTimerResetAt !== undefined && input.archiveTimerResetAt !== null
  if (hasReset && !isValidTimestamp(input.archiveTimerResetAt)) {
    return { ok: false, reason: 'unknown-activity' }
  }
  const baseAt = Math.max(
    input.lastActivityAt,
    hasReset ? input.archiveTimerResetAt! : 0,
    hasArchivedAt ? input.archivedAt! : 0
  )
  return { ok: true, baseAt, archived: hasArchivedAt }
}

/** Pure, single-step decision: an unarchived group can only be archived, never deleted in the same pass. */
export function evaluateBotGroupCleanup(input: BotGroupCleanupInput): BotGroupCleanupDecision {
  if (!isValidTimestamp(input.now)) {
    return { action: 'keep', reason: 'unknown-activity' }
  }
  if (input.keepFromCleanup) {
    return { action: 'keep', reason: 'kept' }
  }
  if (input.hasActiveMembers) {
    return { action: 'keep', reason: 'active-members' }
  }
  if (input.hasUnansweredQuestions) {
    return { action: 'keep', reason: 'unanswered-questions' }
  }
  const base = resolveBaseAt(input)
  if (!base.ok) {
    return { action: 'keep', reason: base.reason }
  }
  const rule = base.archived ? input.policy.autoDelete : input.policy.autoArchive
  if (!rule.enabled) {
    return { action: 'keep', reason: 'disabled' }
  }
  const dueAt =
    base.baseAt +
    normalizeDays(rule.afterDays, BOT_GROUP_CLEANUP_DEFAULT_DAYS) * BOT_GROUP_CLEANUP_DAY_MS
  if (input.now < dueAt) {
    return { action: 'keep', reason: 'not-due' }
  }
  return base.archived
    ? { action: 'delete', baseAt: base.baseAt, dueAt }
    : { action: 'archive', baseAt: base.baseAt, dueAt }
}

function daysUntilDue(input: BotGroupCleanupInput, expectArchived: boolean): number | null {
  if (
    !isValidTimestamp(input.now) ||
    input.keepFromCleanup ||
    input.hasActiveMembers ||
    input.hasUnansweredQuestions
  ) {
    return null
  }
  const base = resolveBaseAt(input)
  if (!base.ok || base.archived !== expectArchived) {
    return null
  }
  const rule = expectArchived ? input.policy.autoDelete : input.policy.autoArchive
  if (!rule.enabled) {
    return null
  }
  const dueAt =
    base.baseAt +
    normalizeDays(rule.afterDays, BOT_GROUP_CLEANUP_DEFAULT_DAYS) * BOT_GROUP_CLEANUP_DAY_MS
  const remainingMs = dueAt - input.now
  return remainingMs <= 0 ? 0 : Math.ceil(remainingMs / BOT_GROUP_CLEANUP_DAY_MS)
}

export function botGroupArchiveDaysRemaining(input: BotGroupCleanupInput): number | null {
  return daysUntilDue(input, false)
}

export function botGroupDeleteDaysRemaining(input: BotGroupCleanupInput): number | null {
  return daysUntilDue(input, true)
}
