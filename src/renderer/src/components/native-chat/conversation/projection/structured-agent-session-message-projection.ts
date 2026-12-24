import type {
  AgentJournalRenderItem,
  AgentJournalSubmission
} from '../../../../../../shared/agent-session/journal/agent-session-journal-types'
import {
  type StructuredAgentSessionOptimisticMessage,
  projectStructuredAgentSessionMessages as projectMessages
} from '../../../../../../shared/agent-session/view/structured-agent-session-message-projection'
import { createStructuredAgentSessionMessageProjection } from '../../../../../../shared/agent-session/view/structured-agent-session-message-stream'
import { createStructuredQuestionProjection } from '../../../../../../shared/native-chat/transcript/messages/structured-agent-question-projection'
import type { NativeChatMessage } from '../../../../../../shared/native-chat/native-chat-types'
import { botGroupRoomPostOfPrompt } from '../../../../../../shared/bots/bot-group-room-prompt'
import { projectStructuredOrcaCardItem } from '../../../../../../shared/structured-automation-saved-projection'

/** A room turn's prompt in a member's own chat reads as the post that woke it. */
function projectItem(item: AgentJournalRenderItem): NativeChatMessage | null {
  const message = projectStructuredOrcaCardItem(item)
  if (message?.role !== 'user') {
    return message
  }
  const blocks = message.blocks.map((block) => {
    const post = block.type === 'text' ? botGroupRoomPostOfPrompt(block.text) : null
    return post
      ? { type: 'text' as const, text: post.from ? `**${post.from}**\n\n${post.text}` : post.text }
      : block
  })
  return { ...message, blocks }
}

export const desktopStructuredTranscript = createStructuredQuestionProjection(projectItem)

/** Keep host-recorded rejections in place as not sent unless a queue card owns them. */
export function projectStructuredAgentSessionMessages(
  items: readonly AgentJournalRenderItem[],
  optimistic: readonly StructuredAgentSessionOptimisticMessage[],
  submissions: readonly AgentJournalSubmission[]
) {
  return projectMessages(items, optimistic, submissions, desktopStructuredTranscript.messages)
}

/** One mounted chat's messages across journal commits. */
export function createDesktopStructuredAgentSessionMessageProjection() {
  return createStructuredAgentSessionMessageProjection(desktopStructuredTranscript.messages)
}
