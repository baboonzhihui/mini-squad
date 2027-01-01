// Build AI-readable failure reasons strictly from structured facts, never from raw provider text.
import type { AgentSessionStatusSummary } from '../agent-session/agent-session-wire'
import {
  readAgentSessionFailureFact,
  type AgentSessionFailureFact
} from '../agent-session/failures/agent-session-failure'
import {
  agentSessionFailureSentence,
  type AgentSessionFailureSurface
} from '../agent-session/failures/agent-session-failure-words'
import { formatUsageLimitResetClock } from '../agent-session/failures/agent-session-usage-limit'
import type { AgentJournalRenderItem } from '../agent-session/journal/agent-session-journal-types'
import { tuiAgentDisplayName } from '../agent-launch/catalog/tui-agent-display-names'
import { usageLimitStopOf } from '../bots/bot-usage-limit-stop'
import {
  GENERIC_FAILURE_REASON,
  sanitizeSquadReadChatResult
} from './agent-failure-reason-sanitize'

export { GENERIC_FAILURE_REASON, sanitizeSquadReadChatResult }
export const GENERIC_NOT_STARTED_REASON = 'This turn did not start. Open the chat for details.'

const SAFE_RETRY_ERROR_CODE = /^[a-z][a-z0-9_]{0,31}$/i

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

/** True for error rows and usage-limit warning rows; session/retry notices never count as failures. */
export function isFailureStatusItem(item: AgentJournalRenderItem): boolean {
  if (item.body.kind !== 'status') {
    return false
  }
  if (item.body.tone === 'error') {
    return true
  }
  const rawFailure = 'failure' in item.body ? item.body.failure : undefined
  return readAgentSessionFailureFact(rawFailure)?.kind === 'usageLimitReached'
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
