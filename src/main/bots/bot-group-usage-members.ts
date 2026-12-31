// Who was in a group's rooms, and the engine conversations behind each member's chats.
import type { BotGroup } from '../../shared/bots/bot-group'
import type { BotGroupUsageQuery, BotUsageGap } from '../../shared/bots/bot-group-usage'
import type { SessionUsageSource } from '../../shared/agent-usage/session-usage'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { readAgentSessionRecordStore } from '../runtime/orchestration/addressing/session-lineage/structured-session-lineage'
import { runtimeBotGroups } from './bot-group-runtime'
import { botOfSession } from './bot-session-tabs'

/** Far enough back to name a member whose bot is gone; older ones stay unnamed. */
const NAMING_MESSAGES = 200

/** One engine conversation, and the chats whose turns ran in it. */
export type MemberSource = SessionUsageSource & { chatIds: string[] }

export type MemberChats = {
  botId: string | null
  name: string | null
  former: boolean
  /** Every chat it had here, those a /clear left behind included. */
  chatIds: string[]
  sources: MemberSource[]
  /** Chats that ran, but whose own record is gone, by the engine they ran on. */
  lost: BotUsageGap[]
  lostChatIds: string[]
}

type Named = { botId: string; name: string; agent: string }

/** The engine conversations behind one chat: one per engine, resume, fork or /clear. */
function conversationsOf(sessionId: string): { chatIds: string[]; sources: MemberSource[] } | null {
  const records = readAgentSessionRecordStore()
  const record = records?.getRecord(sessionId)
  if (!record) {
    return null
  }
  const chatIds = [...(records?.listClearedFrom?.(sessionId) ?? []), sessionId]
  return {
    chatIds,
    sources: chatIds.flatMap((id) =>
      (records?.getRecord(id)?.providerHandleChain ?? []).map(({ handle }) => ({
        agent: handle.agent,
        nativeId: handle.nativeId,
        chatIds: [id]
      }))
    )
  }
}

export function usageMembersOf(
  runtime: OrcaRuntimeService,
  group: BotGroup,
  { threadId, botId }: Pick<BotGroupUsageQuery, 'threadId' | 'botId'>
): MemberChats[] {
  const { store } = runtimeBotGroups(runtime)
  const bots = new Map(runtime.bots.list().map((bot) => [bot.id, bot]))
  const rooms = [
    { ...group, threadId: null },
    ...(group.threads ?? []).map((thread) => ({ ...thread, threadId: thread.id }))
  ].filter((room) => threadId === undefined || room.threadId === threadId)
  const members = new Map<string, MemberChats>()
  const counted = new Set<string>()
  const add = (sessionId: string, known: Named | null, former: boolean): void => {
    if (counted.has(sessionId) || (botId !== undefined && known?.botId !== botId)) {
      return
    }
    counted.add(sessionId)
    const key = known?.botId ?? ''
    const member = members.get(key) ?? {
      botId: known?.botId ?? null,
      name: known?.name ?? null,
      former: true,
      chatIds: [],
      sources: [],
      lost: [],
      lostChatIds: []
    }
    members.set(key, member)
    member.former &&= former
    const conversations = conversationsOf(sessionId)
    member.chatIds.push(...(conversations?.chatIds ?? [sessionId]))
    for (const source of conversations?.sources ?? []) {
      const same = member.sources.find(({ nativeId }) => nativeId === source.nativeId)
      if (same) {
        same.chatIds.push(...source.chatIds.filter((id) => !same.chatIds.includes(id)))
      } else {
        member.sources.push(source)
      }
    }
    if (!conversations && known) {
      member.lost.push({ agent: known.agent, reason: 'not-found', chats: 1 })
      member.lostChatIds.push(sessionId)
    }
  }
  for (const room of rooms) {
    for (const { botId: id, sessionId } of room.members) {
      const bot = bots.get(id)
      add(sessionId, bot ? { botId: id, name: bot.name, agent: bot.agent } : null, false)
    }
    const former = room.formerSessionIds ?? []
    // Read only when someone left whose home no longer says who it was.
    let said: Map<string, Named> | null = null
    for (const sessionId of former) {
      const bot = botOfSession(runtime.bots, sessionId)
      said ??= bot
        ? said
        : new Map(
            store
              .roomMessages(group.id, room.threadId ?? undefined, NAMING_MESSAGES)
              .flatMap(({ turns }) => turns)
              .map((turn) => [
                turn.sessionId,
                { botId: turn.botId, name: turn.botName, agent: turn.agent }
              ])
          )
      add(
        sessionId,
        bot ? { botId: bot.id, name: bot.name, agent: bot.agent } : (said?.get(sessionId) ?? null),
        true
      )
    }
  }
  return [...members.values()]
}
