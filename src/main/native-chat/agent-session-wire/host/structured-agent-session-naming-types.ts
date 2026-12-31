import type { AgentSessionNamingError } from '../../../../shared/agent-session/agent-session-wire'
import type { SetAgentSessionUserName } from '../../../runtime/agent-session/records/agent-session-record-conversation-name'

export type SetUserConversationName = StructuredAgentSessionConversationNaming['setUserName']

/** Published only while the chat is still named forName. */
export type StructuredChatNamingFailure = AgentSessionNamingError & { forName: string }

export type StructuredAgentSessionConversationNaming = {
  publishName: (workspaceId: string, sessionId: string) => void
  activeSessionIds: () => string[]
  failure: (sessionId: string) => StructuredChatNamingFailure | undefined
  /** Full failed naming output; local-only, never published. */
  failureOutput: (sessionId: string) => string | null
  /** Start or join naming; false if the host has no such chat. */
  regenerate: (sessionId: string) => boolean
  /** Saves the user's name for the chat; null when the host has no such chat. `name` is what the
   *  chat is called afterwards, which differs from the request when a legacy alias was refused. */
  setUserName: SetAgentSessionUserName
  /** Applies an automatic provider title unless auto-naming is off or a user, worker, or bot/Home chat owns the name. */
  setProviderName: (sessionId: string, name: string) => Promise<boolean>
}
