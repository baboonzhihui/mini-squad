import {
  botUsageTokens,
  mergeBotUsageGaps,
  sumBotUsage,
  type BotUsageGap,
  type BotUsageMember,
  type BotUsageMiss,
  type BotUsageStart,
  type BotUsageTokens
} from '../../shared/bots/bot-group-usage'
import {
  addSessionTokens,
  sessionCallTokens,
  sessionInputTokens,
  sessionUncachedTokens,
  type SessionTokens,
  type SessionUsageCall
} from '../../shared/agent-usage/session-usage'
import type { TaskSpan } from './bot-group-task-spans'
import type { MemberChats } from './bot-group-usage-members'

export type MemberCall = SessionUsageCall & {
  agent: string
  chatIds: readonly string[]
  /** Absent until calls are sorted by task; null when it can't be told. */
  taskId?: string | null
}

export type MemberCalls = MemberChats & {
  calls: MemberCall[]
  gaps: BotUsageGap[]
  /** At least one conversation's record was read. */
  read: boolean
  /** Chats with a conversation whose record couldn't be read. */
  unreadChats: ReadonlySet<string>
  spans: (TaskSpan & { chatId: string })[]
}

const NOTHING: SessionTokens = {
  calls: 0,
  freshInputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
  outputTokens: 0
}

/** Chats that were read and used nothing are a zero; ones that couldn't be are no number at all. */
export function callsTokens(calls: readonly MemberCall[], read: boolean): BotUsageTokens | null {
  return sumBotUsage(calls.map(sessionCallTokens)) ?? (read ? botUsageTokens(NOTHING) : null)
}

/** Null when its engines report no cache reads: then nothing says what missed. */
export function callsMisses(calls: readonly MemberCall[]): BotUsageMiss[] | null {
  const later = calls.filter((call) => !call.first)
  if (later.length > 0 && later.every((call) => call.cacheUntold)) {
    return null
  }
  return later
    .flatMap(({ miss, ...call }) =>
      miss
        ? [
            {
              ...miss,
              at: call.at,
              agent: call.agent,
              model: call.model,
              inputTokens: sessionInputTokens(call),
              uncachedInputTokens: sessionUncachedTokens(call),
              ...(call.taskId === undefined ? {} : { taskId: call.taskId })
            }
          ]
        : []
    )
    .toSorted((left, right) => left.at - right.at)
}

function callsStarts(calls: readonly MemberCall[]): BotUsageStart[] {
  const starts = new Map<string, BotUsageStart>()
  for (const call of calls) {
    if (!call.first) {
      continue
    }
    const key = `${call.agent}\0${call.subagent ?? ''}`
    const sum = starts.get(key)
    starts.set(key, {
      agent: call.agent,
      ...(call.subagent ? { subagents: true } : {}),
      conversations: (sum?.conversations ?? 0) + 1,
      inputTokens: (sum?.inputTokens ?? 0) + sessionInputTokens(call),
      uncachedInputTokens: (sum?.uncachedInputTokens ?? 0) + sessionUncachedTokens(call)
    })
  }
  return [...starts.values()]
}

export function memberUsage(member: MemberCalls): BotUsageMember {
  const { botId, name, former, calls, gaps } = member
  const models = new Map<string, { agent: string; model: string | null; tokens: SessionTokens }>()
  for (const call of calls) {
    const { agent, model } = call
    const key = `${agent}\0${model ?? ''}`
    const sum = models.get(key)?.tokens
    const one = sessionCallTokens(call)
    models.set(key, { agent, model, tokens: sum ? addSessionTokens(sum, one) : one })
  }
  const tokens = callsTokens(calls, member.read || gaps.length === 0)
  return {
    botId,
    name,
    ...(former ? { former } : {}),
    tokens,
    models: [...models.values()]
      .map(({ agent, model, tokens: used }) => ({ agent, model, ...botUsageTokens(used) }))
      .toSorted((left, right) => right.inputTokens - left.inputTokens),
    misses: tokens && callsMisses(calls),
    starts: callsStarts(calls),
    gaps: mergeBotUsageGaps(gaps)
  }
}
