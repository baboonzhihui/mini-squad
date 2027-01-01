// Keep bot rejection copy tables out of shared chat-read bundles.
import { tuiAgentDisplayName } from '../agent-launch/catalog/tui-agent-display-names'
import {
  GENERIC_NOT_STARTED_REASON,
  type AgentFailureDescription
} from '../agent-conversations/agent-failure-reason'
import { botFailureText, readBotFailure, type BotFailureCode } from './bot-failure-copy'

// Only bot failure codes whose templates contain no free-text params (`detail`, paths, names, etc.).
const SAFE_BOT_FAILURE_CODES: ReadonlySet<BotFailureCode> = new Set([
  'groupMessageIdReused',
  'groupChangedBeforeSend',
  'groupEmptyBeforeSend',
  'groupRequestUnverifiable',
  'groupTurnInactive',
  'groupBotPaused',
  'groupBotPausedNotStarted',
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
  'groupReplierNotMember',
  'groupMailNeverStarted',
  'groupHandoffRetrying'
])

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
  if (known.code === 'groupMentionAmbiguous') {
    return { reason: 'Correct the ambiguous bot mention before sending.' }
  }
  if (known.code === 'groupMentionUnavailable') {
    return { reason: 'Correct the unavailable or ambiguous bot mention before sending.' }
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
  return { reason: botFailureText(known, (_key, fallback) => fallback) }
}
