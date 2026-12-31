import { readAgentJournalTurn } from '../agent-session/lifecycle/records/agent-session-turn-record'
import { structuredAgentSessionCommandTurn } from '../agent-session/view/structured-agent-session-command-turn-identity'
import { structuredAgentTurnAnchors } from '../native-chat/transcript/turns/native-chat-turn-membership'
import {
  botGroupOrcaContinue,
  botGroupSendOperation,
  turnSubmission,
  type GroupJournal
} from './bot-group-journal'

export type BotGroupTurnSpan = {
  startedAt: number
  /** Null while it runs; its last row's time when it was over without its end being seen. */
  completedAt: number | null
  /** Null when no message is known to have opened it. */
  operationId: string | null
  /** Messages it took in while running, which another one opened. */
  joined: { at: number; operationId: string }[]
}

/** When each root turn ran and the group operation it served, oldest first; a turn no message
 *  opened continues the one before it, as in `botGroupLatestOperation`. */
export function botGroupTurnSpans(snapshot: GroupJournal): BotGroupTurnSpan[] {
  const anchors = structuredAgentTurnAnchors(snapshot.items, snapshot.submissions)
  const turns = new Map(
    snapshot.items.map((item) => [item.itemId, readAgentJournalTurn(item.body)] as const)
  )
  const lastRowAt = new Map<string, number>()
  for (const { turnScope, observedAt } of snapshot.items) {
    if (turnScope?.kind === 'turn') {
      const { turnItemId } = turnScope
      lastRowAt.set(turnItemId, Math.max(observedAt, lastRowAt.get(turnItemId) ?? 0))
    }
  }
  let operationId: string | null = null
  const spans: BotGroupTurnSpan[] = []
  for (const turnItemId of anchors.keys()) {
    const submission = turnSubmission(snapshot, turnItemId, anchors)
    const opened =
      submission && !botGroupOrcaContinue(submission) ? botGroupSendOperation(submission) : null
    // A compaction is its own work: what the agent does next continues the work before it.
    const isCommand =
      submission !== undefined &&
      structuredAgentSessionCommandTurn(submission.clientMessageId)?.itemId === turnItemId
    if (opened !== null && !isCommand) {
      operationId = opened
    }
    const turn = turns.get(turnItemId)
    if (turn?.startedAt === undefined) {
      continue
    }
    spans.push({
      startedAt: turn.startedAt,
      completedAt:
        turn.completedAt ??
        (turn.state === 'running'
          ? null
          : Math.max(turn.startedAt, lastRowAt.get(turnItemId) ?? 0)),
      operationId: opened ?? operationId,
      joined: snapshot.submissions.flatMap((sent) =>
        sent.answeredInTurn?.via === 'steer' && sent.answeredInTurn.turnItemId === turnItemId
          ? [
              {
                at: sent.handedOverAt ?? sent.submittedAt,
                operationId: botGroupSendOperation(sent)
              }
            ]
          : []
      )
    })
  }
  return spans.toSorted((left, right) => left.startedAt - right.startedAt)
}
