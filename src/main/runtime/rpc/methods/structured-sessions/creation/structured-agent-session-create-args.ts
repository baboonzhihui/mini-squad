import type { NewChatTabPerson } from '../../../../../bots/team-share/teammate-rules'
import type { ChatAuthor } from './structured-agent-session-create-tab-person'
import type { AgentSessionMutationEnvelope } from '../../../../../../shared/agent-session/agent-session-wire'
import type { StructuredAgentSessionHost } from '../../../../../native-chat/agent-session-wire/host/structured-agent-session-host'
import type { StructuredAgentSessionCaller } from '../../../../../native-chat/agent-session-wire/host/structured-agent-session-host-types'
import type { StructuredAgentSessionFirstMessage } from '../../../../../../shared/agent-session/lifecycle/operations/structured-agent-session-create'
import type { OrcaRuntimeService } from '../../../../orca-runtime'
import type { StructuredAgentId } from '../../../../../../shared/agent-session/lifecycle/provider-handles/agent-session-provider-handle'

export type StructuredAgentSessionCreateArgs = {
  runtime: OrcaRuntimeService
  ensureHost: () => Promise<StructuredAgentSessionHost>
  caller: StructuredAgentSessionCaller
  envelope: AgentSessionMutationEnvelope
  worktree: string
  agent: StructuredAgentId
  activate: boolean
  optionsMode?: 'replace-model-selection'
  options?: Readonly<Record<string, string>>
  tabId?: string
  /** Create without starting the agent; its first message starts it. */
  atRest?: true
  /** Whom the chat's tab is for, decided by the creator (`commitStructuredAgentSessionCreate`). */
  person: NewChatTabPerson
  stampsActsFor?: true
  author?: ChatAuthor
  firstMessage?: StructuredAgentSessionFirstMessage
  signal?: AbortSignal
  userConversationName?: string
  beforeFirstMessage?: () => void | Promise<void>
  beforeDelivery?: () => boolean
}
