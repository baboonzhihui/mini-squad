// A paused bot's own chats and group seats start no turn and take no orchestration mail; resuming delivers what they held.
import type { AgentSessionConversationView } from '../../shared/agent-session/lifecycle/leases/agent-session-conversation-view'
import type { Bot } from '../../shared/bot-types'
import { botGroupRoomMembers, isBotGroupMemberSession } from '../../shared/bots/bot-group'
import { botOfHomeWorkspace } from '../../shared/bots/bot-homes'
import { getStructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { readAgentSessionRecordStore } from '../runtime/orchestration/addressing/session-lineage/structured-session-lineage'
import type { OrchestrationDb } from '../runtime/orchestration/db/orchestration-db'
import type { BotController } from './bot-controller'
import { loadedBotGroupMemberBotId, loadedBotGroups } from './bot-group-runtime'
import { isBotOwnChat } from './bot-own-chat'
import { botOfSession } from './bot-session-tabs'

type BotMailRuntime = {
  bots: Pick<BotController, 'list'>
  getOrchestrationDb: () => OrchestrationDb
}

/** The paused bot `sessionId` is an own chat or group seat of: nothing starts there and its mail
 *  waits unread until the bot is resumed. Workers running in the bot's home go on. */
export function pausedBotOfChat(
  runtime: BotMailRuntime,
  sessionId: string,
  founding?: AgentSessionConversationView
): Bot | null {
  const bots = runtime.bots.list()
  if (!bots.some((bot) => bot.paused)) {
    return null
  }
  if (isBotGroupMemberSession(sessionId)) {
    const seatBotId = loadedBotGroupMemberBotId(runtime, sessionId)
    return seatBotId ? (bots.find((bot) => bot.id === seatBotId && bot.paused) ?? null) : null
  }
  const bot = founding
    ? botOfHomeWorkspace(bots, founding.location.workspaceId)
    : botOfSession(runtime.bots, sessionId)
  if (!bot?.paused) {
    return null
  }
  const store = readAgentSessionRecordStore()
  const record = founding ?? store?.getRecord(sessionId)
  return store && record && isBotOwnChat(record, runtime.getOrchestrationDb(), store) ? bot : null
}

/** Whether `sessionId` belongs to a paused bot's own chat or group seat. */
export function chatPaused(
  runtime: BotMailRuntime,
  sessionId: string,
  founding?: AgentSessionConversationView
): boolean {
  return pausedBotOfChat(runtime, sessionId, founding) !== null
}

/** Whether `sessionId` is one of a paused bot's own chats or group seats: its mail waits unread
 *  until the bot is resumed. Workers running in the bot's home keep taking theirs. */
export function pausedBotChatHoldsMail(runtime: BotMailRuntime, sessionId: string): boolean {
  return pausedBotOfChat(runtime, sessionId) !== null
}

/** On resume a bot's chats and group seats take the mail they held as after any busy period: each
 *  gets its idle edge's redrive, and its queue looks again at the cards it walked past. */
export function releaseHeldBotMail(
  runtime: BotMailRuntime & { redriveStructuredSessionMail: (sessionId: string) => void },
  bot: Pick<Bot, 'id'>
): void {
  const store = readAgentSessionRecordStore()
  if (!store) {
    return
  }
  const bots = runtime.bots.list()
  const db = runtime.getOrchestrationDb()
  const host = getStructuredAgentSessionHost()
  const resume = (sessionId: string) => {
    runtime.redriveStructuredSessionMail(sessionId)
    host?.wakeQueuedMessages(sessionId)
  }
  for (const record of store.listRecords()) {
    if (
      botOfHomeWorkspace(bots, record.location.workspaceId)?.id === bot.id &&
      isBotOwnChat(record, db, store)
    ) {
      resume(record.sessionId)
    }
  }
  const groups = loadedBotGroups(runtime)
  if (!groups) {
    return
  }
  for (const { botId, sessionId } of groups.store.list().flatMap(botGroupRoomMembers).flat()) {
    if (botId === bot.id && store.getRecord(sessionId)) {
      resume(sessionId)
      host?.conversation(sessionId).catch((error: unknown) => {
        console.warn('[bots] could not resume a group seat', error)
      })
    }
  }
}
