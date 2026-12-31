import type { AgentSessionConversationView } from '../../../../shared/agent-session/lifecycle/leases/agent-session-conversation-view'
import { agentSessionRefusalError } from '../../../../shared/agent-session/failures/agent-session-wire-refusals'
import type { StructuredAgentSessionHostDeps } from '../host/structured-agent-session-host-types'

type PausableHost = { deps: Pick<StructuredAgentSessionHostDeps, 'chatPaused'> }
type InstallableHost = { deps: Pick<StructuredAgentSessionHostDeps, 'agentInstalled' | 'store'> }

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

/** Whether the chat's agent was uninstalled in Settings since: it shows its history and starts nothing. */
export function chatAgentUninstalled(
  { deps }: InstallableHost,
  sessionId: string,
  agent: string | undefined = deps.store.getRecord?.(sessionId)?.provider
): boolean {
  return agent !== undefined && deps.agentInstalled?.(agent) === false
}

/** Refuses a paused bot's chat, and one whose agent isn't installed unless the turn goes to `agent`,
 *  which is. */
export function assertChatMayWork(
  context: PausableHost & InstallableHost,
  sessionId: string,
  agent?: string
): void {
  assertChatNotPaused(context, sessionId)
  if (chatAgentUninstalled(context, sessionId, agent)) {
    throw agentSessionRefusalError(
      'agent_session_operation_invalid',
      { reason: 'agentNotInstalled' },
      'The agent in this chat isn’t installed. Install it in Settings → AI providers, or pick another agent.'
    )
  }
}
