import { BotFailureError } from '../../shared/bots/bot-failure-copy'
import type { BotGroupMessage, BotGroupTurn } from '../../shared/bots/bot-group'
import { recordTurnError } from './bot-group-turn-error'
import type { BotGroupRuntime } from './bot-group-runtime'

export function endMemoryQueuedTurns(
  groups: BotGroupRuntime,
  code: 'groupTurnInactive' | 'groupBotPaused' | 'groupArchived',
  matches: (message: BotGroupMessage, turn: BotGroupTurn) => boolean
): void {
  groups.backgroundChecks.cancel(matches)
  const affected = new Set<string>()
  for (const { message, turn } of groups.store.pending()) {
    if (groups.memoryQueue.has(turn.operationId) && matches(message, turn)) {
      recordTurnError(groups, message.id, turn.operationId, new BotFailureError(code))
      groups.store.delivered([turn.operationId])
      affected.add(message.groupId)
    }
  }
  for (const groupId of affected) {
    groups.changed(groupId)
  }
}
