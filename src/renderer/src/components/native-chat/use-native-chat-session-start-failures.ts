import type { useNativeChatStructuredSessionController } from './use-native-chat-structured-session-controller'
import type { useStructuredNativeChatSubmitReveal as useSubmitReveal } from './pane/actions/use-structured-native-chat-submit-reveal'
import { dispatchWasWithdrawn } from '../../../../shared/agent-session/requests/structured-agent-session-dispatch-rejection'
import { useStructuredAgentSessionStartFailureFacts } from '@/components/native-chat/messages/notices/use-structured-agent-session-start-failure-facts'

export function useNativeChatSessionStartFailures(
  controller: ReturnType<typeof useNativeChatStructuredSessionController>['controller'],
  submits: ReturnType<typeof useSubmitReveal>,
  activeAgent: string
) {
  const needsFailureFacts =
    submits.queuedMessages.cards.some((card) => card.state === 'returned') ||
    controller.submissions.some(
      (submission) => submission.dispatchState === 'rejected' && !dispatchWasWithdrawn(submission)
    )
  return useStructuredAgentSessionStartFailureFacts(
    controller.journalItems,
    needsFailureFacts || activeAgent === 'claude' || activeAgent === 'antigravity',
    controller.submissions
  )
}
