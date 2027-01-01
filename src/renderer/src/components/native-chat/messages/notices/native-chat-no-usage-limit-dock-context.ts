import { createContext } from 'react'
import { getIntlLocaleForCopy } from '@/i18n/i18n'
import type { AgentSessionFailureFact } from '../../../../../../shared/agent-session/failures/agent-session-failure'
import { agentSessionFailureSentence } from '../../../../../../shared/agent-session/failures/agent-session-failure-words'
import { formatUsageLimitResetClock } from '../../../../../../shared/agent-session/failures/agent-session-usage-limit'
import { sayAgentSessionFailureTranslated } from './agent-session-failure-words-text'

/** Rows shown where no usage-limit card exists (a group room), so they say the limit themselves. */
export const NativeChatNoUsageLimitDockContext = createContext(false)

/** What the card would say, in the reader's language and clock: the limit and when it resets. */
export function nativeChatRoomUsageLimitText(
  failure: AgentSessionFailureFact,
  agentName: string | undefined
): string {
  return agentSessionFailureSentence(
    failure,
    'row',
    {
      agentName,
      usageLimitReset: (at) =>
        formatUsageLimitResetClock(
          at,
          undefined,
          getIntlLocaleForCopy('components.native-chat.failureWords.usageLimitResetsAt')
        )
    },
    sayAgentSessionFailureTranslated
  )
}
