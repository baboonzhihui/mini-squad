import type { AgentJournalSubmission } from '../../../../shared/agent-session/journal/agent-session-journal-types'
import type { AgentSessionQueuedSendReceipt } from '../../../../shared/agent-session/agent-session-wire'
import type { QueuedMessageRow } from '../../agent-session-journal/queued-messages/queued-message-table'
import type { CommandReceiptResult } from '../../agent-session-journal/writing/command-receipt-schema'
import type { AgentSessionTurnContext } from '../operations/structured-agent-session-turns'

export function queuedReceipt(card: QueuedMessageRow): AgentSessionQueuedSendReceipt {
  return { messageId: card.messageId, position: card.position, state: card.state }
}

export async function submissionFor(
  ctx: AgentSessionTurnContext,
  clientMessageId: string
): Promise<AgentJournalSubmission | undefined> {
  return ctx.journal.reads.submission(clientMessageId)
}

export function submissionRowReceipt(
  ctx: AgentSessionTurnContext,
  submission: AgentJournalSubmission | undefined
): CommandReceiptResult {
  if (submission?.submittedSequence === undefined) {
    throw new Error('an acknowledged hand-off requires its submission row')
  }
  return {
    kind: 'journal-row',
    epoch: ctx.journal.cursor().epoch,
    sequence: submission.submittedSequence
  }
}
