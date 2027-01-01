import { deliverTurn } from './bot-group-delivery'
import { memoryMailId } from './bot-group-memory-mail'
import type { BotGroupRuntime } from './bot-group-runtime'

export function resumePendingGroupDeliveries(groups: BotGroupRuntime): void {
  if (!groups.runtime.bots.enabled()) {
    return
  }
  for (const { message, turn } of groups.store.pending()) {
    const mailId = memoryMailId(turn.operationId)
    if (!mailId) {
      void deliverTurn(groups, message, turn)
      continue
    }
    const db = groups.runtime.getOrchestrationDb()
    const row = db.getMessageById(mailId)
    if (!row || row.read) {
      groups.store.delivered([turn.operationId])
      continue
    }
    const narrowed = groups.narrowMailBatch(turn.sessionId, [row])
    if (narrowed.ended.length) {
      db.markAsDelivered(narrowed.ended, row.to_handle)
      groups.store.delivered([turn.operationId])
    } else if (narrowed.messages.length) {
      groups.runtime.redriveStructuredSessionMail(turn.sessionId)
    }
  }
}
