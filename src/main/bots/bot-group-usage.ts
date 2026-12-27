// Which engine conversations a group's members had, and what they used between two moments.
import type { BotGroup } from '../../shared/bots/bot-group'
import {
  botUsageTokens,
  mergeBotUsageGaps,
  sumBotUsage,
  type BotGroupUsageQuery,
  type BotGroupUsageReport,
  type BotUsageGap,
  type BotUsageMember
} from '../../shared/bots/bot-group-usage'
import {
  addSessionTokens,
  SESSION_USAGE_CALL,
  type SessionTokens,
  type SessionUsageRequest,
  type SessionUsageResponse,
  type SessionUsageSource
} from '../../shared/agent-usage/session-usage'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { readAgentSessionRecordStore } from '../runtime/orchestration/addressing/session-lineage/structured-session-lineage'
import { invokeHostUsageAnalytics } from '../usage/host-usage-analytics'
import { runtimeBotGroups } from './bot-group-runtime'
import { botOfSession } from './bot-session-tabs'

/** Far enough back to name a member whose bot is gone; older ones stay unnamed. */
const NAMING_MESSAGES = 200

type MemberChats = {
  botId: string | null
  name: string | null
  former: boolean
  sources: SessionUsageSource[]
  /** Chats that ran, but whose own record is gone, by the engine they ran on. */
  lost: BotUsageGap[]
}

type Named = { botId: string; name: string; agent: string }

/** The engine conversations behind one chat: one per engine, resume, fork or /clear. */
function sourcesOf(sessionId: string): SessionUsageSource[] | null {
  const records = readAgentSessionRecordStore()
  const record = records?.getRecord(sessionId)
  if (!record) {
    return null
  }
  const chats = [...(records?.listClearedFrom?.(sessionId) ?? []), sessionId]
  return chats.flatMap((id) =>
    (records?.getRecord(id)?.providerHandleChain ?? []).map(({ handle }) => ({
      agent: handle.agent,
      nativeId: handle.nativeId
    }))
  )
}

function membersOf(
  runtime: OrcaRuntimeService,
  group: BotGroup,
  { threadId, botId }: BotGroupUsageQuery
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
      sources: [],
      lost: []
    }
    members.set(key, member)
    member.former &&= former
    const sources = sourcesOf(sessionId)
    for (const source of sources ?? []) {
      if (!member.sources.some(({ nativeId }) => nativeId === source.nativeId)) {
        member.sources.push(source)
      }
    }
    if (!sources && known) {
      member.lost.push({ agent: known.agent, reason: 'not-found', chats: 1 })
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

function memberUsage(
  { botId, name, former, sources, lost }: MemberChats,
  results: SessionUsageResponse
): BotUsageMember {
  const models = new Map<string, { agent: string; model: string | null; tokens: SessionTokens }>()
  const gaps: BotUsageGap[] = [...lost]
  let read = false
  sources.forEach(({ agent }, index) => {
    const result = results[index]
    if (!result || 'gap' in result) {
      gaps.push({ agent, reason: result?.gap ?? 'unreadable', chats: 1 })
      return
    }
    read = true
    for (const { model, ...tokens } of result.rows) {
      const key = `${agent}\0${model ?? ''}`
      const sum = models.get(key)?.tokens
      models.set(key, { agent, model, tokens: sum ? addSessionTokens(sum, tokens) : tokens })
    }
  })
  const rows = [...models.values()].map(({ agent, model, tokens }) => ({
    agent,
    model,
    ...botUsageTokens(tokens)
  }))
  rows.sort((left, right) => right.inputTokens - left.inputTokens)
  const nothing: SessionTokens = {
    calls: 0,
    freshInputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    outputTokens: 0
  }
  return {
    botId,
    name,
    ...(former ? { former } : {}),
    // A chat that was read and used nothing is a zero; one that couldn't be is no number at all.
    tokens: sumBotUsage(rows) ?? (read || gaps.length === 0 ? botUsageTokens(nothing) : null),
    models: rows,
    gaps: mergeBotUsageGaps(gaps)
  }
}

export async function readBotGroupUsage(
  runtime: OrcaRuntimeService,
  query: BotGroupUsageQuery
): Promise<BotGroupUsageReport> {
  const until = query.until ?? Date.now()
  const { store } = runtimeBotGroups(runtime)
  await runtime.ensureStructuredAgentSessionHost().catch(() => undefined)
  const groups = (query.groupId ? [store.get(query.groupId)] : store.list()).map((group) => ({
    group,
    members: membersOf(runtime, group, query)
  }))
  const all = groups.flatMap(({ members }) => members)
  const request: SessionUsageRequest = {
    sources: all.flatMap((member) => member.sources),
    since: query.since,
    until
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: The host's own usage service answers this call with one result per source.
  const results = (
    request.sources.length > 0
      ? await invokeHostUsageAnalytics({ method: SESSION_USAGE_CALL, params: request })
      : []
  ) as SessionUsageResponse
  let at = 0
  const reports = groups.map(({ group, members }) => {
    const used = members.map((member) =>
      memberUsage(member, results.slice(at, (at += member.sources.length)))
    )
    return {
      id: group.id,
      name: group.name,
      tokens: sumBotUsage(used.map((member) => member.tokens)),
      members: used,
      gaps: mergeBotUsageGaps(used.flatMap((member) => member.gaps))
    }
  })
  return {
    since: query.since,
    until,
    tokens: sumBotUsage(reports.map((report) => report.tokens)),
    groups: reports
  }
}
