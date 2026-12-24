import type { ExecutionHostId } from '../../../../shared/execution-host/execution-host'
import { readHostBots } from '@/lib/bot-catalog-snapshot'
import { openBotHomeTabById } from '@/lib/bot-home-open'
import { openBotGroupMemberChat } from './bot-session-open'

/** From a room turn to that bot's own chat in this room; a bot that left the room has only its Home. */
export function openGroupTurnMemberChat(
  hostId: ExecutionHostId,
  turn: { botId: string; sessionId: string; revoked?: boolean }
): void {
  const bot = readHostBots(hostId).find((candidate) => candidate.id === turn.botId)
  void (bot && !turn.revoked
    ? openBotGroupMemberChat(bot, turn.sessionId)
    : openBotHomeTabById({ hostId, id: turn.botId }))
}
