import type { AgentSessionConversationView } from '../../../../shared/agent-session/lifecycle/leases/agent-session-conversation-view'
import { agentSessionRefusalError } from '../../../../shared/agent-session/failures/agent-session-wire-refusals'
import type { StructuredAgentSessionHostDeps } from '../host/structured-agent-session-host-types'

type PausableHost = { deps: Pick<StructuredAgentSessionHostDeps, 'chatPaused'> }

/** Refuses starting work on a paused bot's own chat or group seat. */
export function assertChatNotPaused(
  context: PausableHost,
  sessionId: string,
  founding?: AgentSessionConversationView
): void {
  if (context.deps.chatPaused?.(sessionId, founding)) {
    throw agentSessionRefusalError(
      'agent_session_operation_invalid',
      { reason: 'botPaused' },
      'This bot is paused.'
    )
  }
}
