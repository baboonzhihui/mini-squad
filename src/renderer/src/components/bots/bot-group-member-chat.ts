import type { ExecutionHostId } from '../../../../shared/execution-host/execution-host'
import { readHostBots } from '@/lib/bot-catalog-snapshot'
import { openBotHomeTabById } from '@/lib/bot-home-open'
import { readBotGroupsOnHost } from '@/lib/bot-group-catalog-snapshot'
import { botGroupRoom } from '../../../../shared/bots/bot-group'
import { openBotGroupMemberChat } from './bot-session-open'

/** From a room turn to that bot's own chat in this room; a bot that left the room has only its Home.
 *  A bot moved to another agent is still a member, on a newer chat than an older turn names. */
export function openGroupTurnMemberChat(
  hostId: ExecutionHostId,
  turn: { botId: string; sessionId: string; revoked?: boolean },
  room: { groupId: string | undefined; threadId: string | undefined }
): void {
  const group = turn.revoked
    ? readBotGroupsOnHost(hostId)?.find((candidate) => candidate.id === room.groupId)
    : undefined
  const sessionId = turn.revoked
    ? group &&
      botGroupRoom(group, room.threadId).members.find((member) => member.botId === turn.botId)
        ?.sessionId
    : turn.sessionId
  const bot = readHostBots(hostId).find((candidate) => candidate.id === turn.botId)
  void (bot && sessionId
    ? openBotGroupMemberChat(bot, sessionId)
    : openBotHomeTabById({ hostId, id: turn.botId }))
}
