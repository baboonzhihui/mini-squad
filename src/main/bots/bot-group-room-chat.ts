import {
  botGroupRoomMembers,
  botGroupSessionIds,
  findBotGroupRoomOfSession,
  isBotGroupMemberSession
} from '../../shared/bots/bot-group'
import { squadGroupRoleOf } from '../../shared/bots/squad-group-roles'
import type { Bot } from '../../shared/bot-types'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { runtimeBotGroups } from './bot-group-runtime'
import type { BotItemGroupAuthority } from './bot-items-input'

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

/** The target bot's current member chat inside the exact room or thread that owns `itemChatId`. */
export function roomChatOfItem(
  runtime: OrcaRuntimeService,
  itemChatId: string,
  botId: string
): string | undefined {
  if (!isBotGroupMemberSession(itemChatId)) {
    return undefined
  }
  const { store } = runtimeBotGroups(runtime)
  const found = findBotGroupRoomOfSession(store.list(), itemChatId)
  return found
    ? store.room(found.group.id, found.threadId).members.find((member) => member.botId === botId)
        ?.sessionId
    : undefined
}

/** Group-room authority for a verified current group member chat; undefined outside groups or after leaving. */
export function botItemGroupAuthority(
  runtime: OrcaRuntimeService,
  writer: { bot: Pick<Bot, 'id' | 'name' | 'handle' | 'templateId'>; sessionId: string }
): BotItemGroupAuthority | undefined {
  if (!isBotGroupMemberSession(writer.sessionId)) {
    return undefined
  }
  const { store } = runtimeBotGroups(runtime)
  const found = store.memberOf(writer.sessionId)
  if (!found || found.member.botId !== writer.bot.id) {
    return undefined
  }
  const group = store.get(found.group.id)
  const root = (id: string) => runtime.botItems.chatRootOf(id)
  const chatIds = [...new Set(botGroupSessionIds([group, ...(group.threads ?? [])]).map(root))]
  const memberBotIds = [
    ...new Set(
      botGroupRoomMembers(group)
        .flat()
        .map((member) => member.botId)
    )
  ]
  return {
    role: squadGroupRoleOf(writer.bot) === 'lead' ? 'lead' : 'member',
    chatIds,
    memberBotIds
  }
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
