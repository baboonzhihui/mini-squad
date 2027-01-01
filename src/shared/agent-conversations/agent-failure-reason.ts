// Build AI-readable failure reasons strictly from structured facts, never from raw provider text.
import type { AgentSessionStatusSummary } from '../agent-session/agent-session-wire'
import {
  readAgentSessionFailureFact,
  type AgentSessionFailureFact,
  type AgentSessionFailureKind
} from '../agent-session/failures/agent-session-failure'
import {
  agentSessionFailureSentence,
  type AgentSessionFailureSurface
} from '../agent-session/failures/agent-session-failure-words'
import { formatUsageLimitResetClock } from '../agent-session/failures/agent-session-usage-limit'
import type { AgentJournalRenderItem } from '../agent-session/journal/agent-session-journal-types'
import { tuiAgentDisplayName } from '../agent-launch/catalog/tui-agent-display-names'
import { botFailureText, readBotFailure, type BotFailureCode } from '../bots/bot-failure-copy'
import { usageLimitStopOf } from '../bots/bot-usage-limit-stop'

export const GENERIC_FAILURE_REASON = 'This turn failed. Open the chat for details.'
export const GENERIC_NOT_STARTED_REASON = 'This turn did not start. Open the chat for details.'

const SAFE_RETRY_ERROR_CODE = /^[a-z][a-z0-9_]{0,31}$/i

// Only bot failure codes whose templates contain no free-text params (`detail`, paths, names, etc.).
const SAFE_BOT_FAILURE_CODES: ReadonlySet<BotFailureCode> = new Set([
  'groupMessageIdReused',
  'groupChangedBeforeSend',
  'groupEmptyBeforeSend',
  'groupRequestUnverifiable',
  'groupTurnInactive',
  'groupBotPaused',
  'groupBotUnavailable',
  'groupBotTwice',
  'groupBotGone',
  'groupLocalOnly',
  'groupChanged',
  'groupReplierGone',
  'groupThreadsEnded',
  'groupBusyCannotArchive',
  'groupBusyCannotSwitchFolder',
  'groupCodeChanged',
  'groupCopyNotMerged',
  'groupArchived',
  'groupNeedsLocalBot',
  'groupMentionAmbiguous',
  'groupMentionUnavailable',
  'groupReplierNotMember',
  'groupMailNeverStarted'
])

export type AgentFailureDescription = {
  reason: string
  /** ISO timestamp when Squad will automatically continue after a usage limit. */
  resumesAt?: string
  /** ISO timestamp when a usage limit resets without automatic continuation. */
  resetsAt?: string
}

/** Drop free-text and unvalidated fields before turning a failure fact into words. */
export function sanitizeAgentFailureFact(raw: unknown): AgentSessionFailureFact | undefined {
  const fact = readAgentSessionFailureFact(raw)
  if (!fact) {
    return undefined
  }
  const { detail: _detail, failedMcpServer: _server, retry, ...rest } = fact
  const safeRetry = retry
    ? {
        ...(retry.error && SAFE_RETRY_ERROR_CODE.test(retry.error) ? { error: retry.error } : {}),
        ...(retry.status !== undefined ? { status: retry.status } : {}),
        ...(retry.attempt !== undefined ? { attempt: retry.attempt } : {}),
        ...(retry.maxRetries !== undefined ? { maxRetries: retry.maxRetries } : {})
      }
    : undefined
  return {
    ...rest,
    ...(safeRetry && Object.keys(safeRetry).length > 0 ? { retry: safeRetry } : {})
  }
}

/** Describe a structured agent failure without quoting provider diagnostics, accounts or raw errors. */
export function describeAgentFailure({
  failure,
  agent,
  usageLimitContinue,
  turnItemId,
  surface = 'row',
  now = Date.now(),
  locale
}: {
  failure: unknown
  agent?: string | null
  usageLimitContinue?: AgentSessionStatusSummary['usageLimitContinue']
  turnItemId?: string
  surface?: AgentSessionFailureSurface
  now?: number
  locale?: string
}): AgentFailureDescription {
  const safe = sanitizeAgentFailureFact(failure)
  if (!safe) {
    return { reason: surface === 'rejection' ? GENERIC_NOT_STARTED_REASON : GENERIC_FAILURE_REASON }
  }
  const agentName = agent ? (tuiAgentDisplayName(agent) ?? agent) : undefined
  // Match the chat's live continue state only to this exact failed turn.
  const matchedContinue =
    usageLimitContinue && turnItemId && usageLimitContinue.turnItemId === turnItemId
      ? usageLimitContinue
      : undefined
  const activeStop =
    safe.kind === 'usageLimitReached'
      ? usageLimitStopOf(matchedContinue ? { usageLimitContinue: matchedContinue } : undefined, now)
      : null
  const resumesAtMs = activeStop?.auto ? activeStop.at : undefined
  const resetsAtMs =
    activeStop && !activeStop.auto
      ? activeStop.at
      : !activeStop && safe.kind === 'usageLimitReached'
        ? safe.usageLimit?.resetsAt
        : undefined
  const effectiveFact: AgentSessionFailureFact =
    safe.kind === 'usageLimitReached' && resetsAtMs !== undefined && !safe.usageLimit?.resetsAt
      ? { ...safe, usageLimit: { ...safe.usageLimit, resetsAt: resetsAtMs } }
      : safe
  const reason =
    resumesAtMs !== undefined
      ? `${agentSessionFailureSentence(effectiveFact, surface, agentName ? { agentName } : {})} Resumes automatically at ${formatUsageLimitResetClock(resumesAtMs, now, locale)}.`
      : agentSessionFailureSentence(effectiveFact, surface, {
          ...(agentName ? { agentName } : {}),
          ...(resetsAtMs !== undefined
            ? { usageLimitReset: (at) => formatUsageLimitResetClock(at, now, locale) }
            : {})
        })
  return {
    reason,
    ...(resumesAtMs !== undefined ? { resumesAt: new Date(resumesAtMs).toISOString() } : {}),
    ...(resetsAtMs !== undefined ? { resetsAt: new Date(resetsAtMs).toISOString() } : {})
  }
}

// Status rows carrying these facts are progress/context notices, not turn failures.
const NON_TERMINAL_FAILURE_KINDS: ReadonlySet<AgentSessionFailureKind> = new Set([
  'providerRetrying',
  'sessionRestoredWithHistory'
])

/** True for error rows and warning rows carrying a terminal failure fact (such as usage limits). */
export function isFailureStatusItem(item: AgentJournalRenderItem): boolean {
  if (item.body.kind !== 'status') {
    return false
  }
  const rawFailure = 'failure' in item.body ? item.body.failure : undefined
  const fact = readAgentSessionFailureFact(rawFailure)
  if (fact) {
    return !NON_TERMINAL_FAILURE_KINDS.has(fact.kind)
  }
  return item.body.tone === 'error'
}

/** Find the last failure status row (including usage-limit warnings) in a turn's journal items. */
export function lastErrorRowFailure(
  items: readonly AgentJournalRenderItem[]
): { failure: unknown; turnItemId?: string } | null {
  for (let index = items.length - 1; index >= 0; index -= 1) {
    const item = items[index]
    if (item.body.kind === 'status' && isFailureStatusItem(item)) {
      return {
        failure: 'failure' in item.body ? item.body.failure : undefined,
        ...(item.turnScope?.kind === 'turn' ? { turnItemId: item.turnScope.turnItemId } : {})
      }
    }
  }
  return null
}

/** Replace raw error text and splice warning-toned failure notices into chat entries for squad_read. */
export function sanitizeSquadReadChatResult(result: unknown): unknown {
  if (
    !result ||
    typeof result !== 'object' ||
    !('source' in result) ||
    result.source !== 'chat' ||
    !('entries' in result) ||
    !Array.isArray(result.entries)
  ) {
    return result
  }
  const notices =
    'failureNotices' in result && Array.isArray(result.failureNotices) ? result.failureNotices : []
  const byIndex = new Map<number, Record<string, unknown>[]>()
  for (const notice of notices) {
    if (!notice || typeof notice !== 'object') {
      continue
    }
    const reason =
      'reason' in notice && typeof notice.reason === 'string'
        ? notice.reason
        : GENERIC_FAILURE_REASON
    const rawIndex =
      'atIndex' in notice && typeof notice.atIndex === 'number' && Number.isInteger(notice.atIndex)
        ? notice.atIndex
        : result.entries.length
    const clamped = Math.max(0, Math.min(result.entries.length, rawIndex))
    const entry: Record<string, unknown> = {
      kind: 'error',
      text: reason,
      reason,
      ...('resumesAt' in notice && typeof notice.resumesAt === 'string'
        ? { resumesAt: notice.resumesAt }
        : {}),
      ...('resetsAt' in notice && typeof notice.resetsAt === 'string'
        ? { resetsAt: notice.resetsAt }
        : {})
    }
    const bucket = byIndex.get(clamped) ?? []
    bucket.push(entry)
    byIndex.set(clamped, bucket)
  }
  const entries: unknown[] = []
  for (let index = 0; index <= result.entries.length; index += 1) {
    const inserted = byIndex.get(index)
    if (inserted) {
      entries.push(...inserted)
    }
    if (index < result.entries.length) {
      const entry: unknown = result.entries[index]
      if (entry && typeof entry === 'object' && 'kind' in entry && entry.kind === 'error') {
        const reason =
          'reason' in entry && typeof entry.reason === 'string'
            ? entry.reason
            : GENERIC_FAILURE_REASON
        entries.push({ ...entry, text: reason, reason })
      } else {
        entries.push(entry)
      }
    }
  }
  const rest = Object.fromEntries(
    Object.entries(result).filter(([key]) => key !== 'failureNotices')
  )
  return { ...rest, entries }
}

/** Describe a bot turn rejection that never started, using only safe coded copy. */
export function describeBotTurnRejection(failure: unknown): AgentFailureDescription {
  const known = readBotFailure(failure)
  if (!known) {
    return { reason: GENERIC_NOT_STARTED_REASON }
  }
  if (known.code === 'groupRemoteUnreachable' || known.code === 'groupRemoteUnreachableRetry') {
    return {
      reason:
        known.code === 'groupRemoteUnreachableRetry'
          ? "Couldn't reach the remote computer. Post again to retry."
          : "Couldn't reach the remote computer."
    }
  }
  if (known.code === 'groupBotAgentDisabled') {
    const rawAgent = typeof known.params?.agent === 'string' ? known.params.agent : undefined
    const knownLabel = rawAgent ? tuiAgentDisplayName(rawAgent) : undefined
    return {
      reason: knownLabel
        ? `${knownLabel} isn't installed. Install it, or switch to another engine.`
        : 'This engine is not installed. Install it, or switch to another engine.'
    }
  }
  if (!SAFE_BOT_FAILURE_CODES.has(known.code)) {
    return { reason: GENERIC_NOT_STARTED_REASON }
  }
  const reason = botFailureText(known, (_key, fallback) => fallback)
  return { reason }
}
