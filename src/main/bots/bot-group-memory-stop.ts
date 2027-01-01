import { BotFailureError } from '../../shared/bots/bot-failure-copy'
import type { BotGroupMessage, BotGroupTurn } from '../../shared/bots/bot-group'
import { recordTurnError } from './bot-group-turn-error'
import type { BotGroupRuntime } from './bot-group-runtime'
import { memoryMailId } from './bot-group-memory-mail'

export function endMemoryQueuedTurns(
  groups: BotGroupRuntime,
  code: 'groupTurnInactive' | 'groupBotPaused' | 'groupBotPausedNotStarted' | 'groupArchived',
  matches: (message: BotGroupMessage, turn: BotGroupTurn) => boolean
): void {
  groups.backgroundChecks.cancel(matches)
  const affected = new Set<string>()
  for (const { message, turn } of groups.store.pending()) {
    const mailId = memoryMailId(turn.operationId)
    if ((mailId || groups.memoryQueue.has(turn.operationId)) && matches(message, turn)) {
      if (code === 'groupTurnInactive') {
        recordTurnStopped(groups, message.id, turn.operationId)
      } else {
        recordTurnError(groups, message.id, turn.operationId, new BotFailureError(code))
      }
      groups.store.delivered([turn.operationId])
      const db = groups.runtime.getOrchestrationDb()
      const mail = mailId && db.getMessageById(mailId)
      if (mail) {
        db.markAsDelivered([mail.id], mail.to_handle)
      }
      affected.add(message.groupId)
    }
  }
  for (const groupId of affected) {
    groups.changed(groupId)
  }
}

/** A Stop reads as stopped, as it does for a working member, not as a turn that failed to start. */
function recordTurnStopped(groups: BotGroupRuntime, messageId: string, operationId: string): void {
  const current = groups.store.message(messageId)
  if (current) {
    groups.store.update({
      ...current,
      turns: current.turns.map((item) =>
        item.operationId === operationId
          ? { ...item, reply: null, outcome: 'cancellation', stoppedBeforeStart: true }
          : item
      )
    })
  }
}
