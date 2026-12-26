import { findBotGroupRoomOfSession, isBotGroupMemberSession } from '../../shared/bots/bot-group'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { runtimeBotGroups } from './bot-group-runtime'

/** A group member hands an item to another in the room they share, where the room's list shows it. */
export function roomChatOf(
  runtime: OrcaRuntimeService,
  writerSessionId: string | undefined,
  botId: string
): string | undefined {
  if (!writerSessionId || !isBotGroupMemberSession(writerSessionId)) {
    return undefined
  }
  const { store } = runtimeBotGroups(runtime)
  const owner = store.memberOf(writerSessionId)
  return owner
    ? store.room(owner.group.id, owner.threadId).members.find((member) => member.botId === botId)
        ?.sessionId
    : undefined
}

/** The chat `botId` has now in the room `chatId` was its member chat of, once that one was replaced. */
export function currentMemberChat(
  runtime: OrcaRuntimeService,
  botId: string,
  chatId: string
): string {
  if (!isBotGroupMemberSession(chatId)) {
    return chatId
  }
  const { store } = runtimeBotGroups(runtime)
  const found = findBotGroupRoomOfSession(store.list(), chatId)
  return (
    (found &&
      store.room(found.group.id, found.threadId).members.find((member) => member.botId === botId)
        ?.sessionId) ??
    chatId
  )
}
