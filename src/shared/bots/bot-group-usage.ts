// What groups and their bots used, for Settings and for an AI asking: one report, one meaning.
import * as z from 'zod'
import {
  addSessionTokens,
  sessionInputTokens,
  sessionUncachedTokens,
  type SessionCacheMiss,
  type SessionTokens,
  type SessionUsageGap
} from '../agent-usage/session-usage'
import { lazyZodSchema } from '../schema/lazy-zod-schema'

export const BotGroupUsageQuerySchema = lazyZodSchema(() =>
  z.object({
    /** Every group when absent. */
    groupId: z.string().min(1).max(256).optional(),
    /** Null is the group's first conversation; every one when absent. */
    threadId: z.string().min(1).max(256).nullable().optional(),
    botId: z.string().min(1).max(256).optional(),
    /** Only these tasks, each by the id of the post that started it. */
    taskIds: z.array(z.string().min(1).max(512)).min(1).max(20).optional(),
    since: z.number().nonnegative(),
    /** Now when absent. */
    until: z.number().nonnegative().optional()
  })
)
export type BotGroupUsageQuery = z.infer<typeof BotGroupUsageQuerySchema>

export type BotUsageTokens = SessionTokens & {
  /** Everything sent in: fresh, read from the cache and written to it. */
  inputTokens: number
  /** What the cache didn't serve: fresh input and cache writes. */
  uncachedInputTokens: number
  /** Cache reads over all input; null when nothing was sent in, which is not 0%. */
  cacheReadShare: number | null
}

/** Chats whose tokens are not in the numbers, and why. */
export type BotUsageGap = {
  agent: string
  reason: SessionUsageGap
  chats: number
}

export type BotUsageMember = {
  botId: string | null
  /** Null when the bot is gone and nothing names it any more. */
  name: string | null
  /** Left the group, or the bot was deleted; its past use still counts. */
  former?: true
  /** Null when every chat it had here is a gap. */
  tokens: BotUsageTokens | null
  models: (BotUsageTokens & { agent: string; model: string | null })[]
  /** Oldest first; null when its engines never report cache reads, so none can be told. */
  misses: BotUsageMiss[] | null
  starts: BotUsageStart[]
  gaps: BotUsageGap[]
}

/** A call that sent again, uncached, most of what its conversation had sent before. */
export type BotUsageMiss = SessionCacheMiss & {
  at: number
  agent: string
  model: string | null
  inputTokens: number
  uncachedInputTokens: number
  /** The task it was for; null when that can't be told, absent when tasks weren't asked for. */
  taskId?: string | null
}

export type BotUsageMissTotal = { calls: number; uncachedInputTokens: number }

/** What conversations' first calls sent, by engine: the size of a new conversation. */
export type BotUsageStart = {
  agent: string
  /** Of the subagents a bot started, which are conversations of their own. */
  subagents?: true
  conversations: number
  inputTokens: number
  uncachedInputTokens: number
}

/** One bot's part in a task. */
export type BotUsageShare = {
  botId: string | null
  name: string | null
  /** Null when its chat is a gap. */
  tokens: BotUsageTokens | null
  misses: BotUsageMissTotal | null
  /** How long its turns ran. */
  durationMs: number
}

/** A person's post, or an automation's, and every turn that followed from it. */
export type BotUsageTask = {
  id: string
  /** Null is the group's first conversation. */
  threadId: string | null
  at: number
  /** How the post starts; empty when it was only images. */
  text: string
  automation?: true
  /** Began before `since`: only its calls after that are in the numbers. */
  partial?: true
  tokens: BotUsageTokens | null
  misses: BotUsageMissTotal | null
  /** How long any of its bots worked, so not how long it waited for an answer. */
  durationMs: number
  members: BotUsageShare[]
}

export type BotGroupUsage = {
  id: string
  name: string
  tokens: BotUsageTokens | null
  misses: BotUsageMissTotal | null
  members: BotUsageMember[]
  gaps: BotUsageGap[]
  /** Newest first; absent unless one group or some tasks were asked for. */
  tasks?: BotUsageTask[]
  /** Calls that can't be told to be one task's. With `tasks` it adds up to `tokens`. */
  unsorted?: { tokens: BotUsageTokens | null; misses: BotUsageMissTotal | null }
}

export type BotGroupUsageReport = {
  since: number
  until: number
  /** All of `groups` together. */
  tokens: BotUsageTokens | null
  misses: BotUsageMissTotal | null
  groups: BotGroupUsage[]
}

export function botUsageTokens(tokens: SessionTokens): BotUsageTokens {
  const { calls, freshInputTokens, cacheReadTokens, cacheWriteTokens, outputTokens } = tokens
  const inputTokens = sessionInputTokens(tokens)
  return {
    calls,
    inputTokens,
    uncachedInputTokens: sessionUncachedTokens(tokens),
    freshInputTokens,
    cacheReadTokens,
    cacheWriteTokens,
    outputTokens,
    cacheReadShare: inputTokens > 0 ? cacheReadTokens / inputTokens : null
  }
}

/** Null when none of them has numbers. The share comes from the sums, never from other shares. */
export function sumBotUsage(parts: readonly (SessionTokens | null)[]): BotUsageTokens | null {
  const known = parts.filter((part) => part !== null)
  return known.length === 0 ? null : botUsageTokens(known.reduce(addSessionTokens))
}

/** Null when none of them could be told. */
export function sumBotUsageMisses(
  parts: readonly (BotUsageMissTotal | null)[]
): BotUsageMissTotal | null {
  const known = parts.filter((part) => part !== null)
  return known.length === 0
    ? null
    : {
        calls: known.reduce((sum, part) => sum + part.calls, 0),
        uncachedInputTokens: known.reduce((sum, part) => sum + part.uncachedInputTokens, 0)
      }
}

export function botUsageMissTotal(
  misses: readonly Pick<BotUsageMiss, 'uncachedInputTokens'>[] | null
): BotUsageMissTotal | null {
  return (
    misses && {
      calls: misses.length,
      uncachedInputTokens: misses.reduce((sum, miss) => sum + miss.uncachedInputTokens, 0)
    }
  )
}

export function mergeBotUsageGaps(gaps: readonly BotUsageGap[]): BotUsageGap[] {
  const merged = new Map<string, BotUsageGap>()
  for (const gap of gaps) {
    const key = `${gap.agent}\0${gap.reason}`
    merged.set(key, { ...gap, chats: gap.chats + (merged.get(key)?.chats ?? 0) })
  }
  return [...merged.values()]
}

export const BOT_USAGE_RANGES = ['today', '7d', '30d'] as const
export type BotUsageRange = (typeof BOT_USAGE_RANGES)[number]

/** The reader's own calendar days, today included, as the page's other ranges count them. */
export function botUsageRangeStart(range: BotUsageRange, now = new Date()): number {
  const start = new Date(now)
  start.setHours(0, 0, 0, 0)
  start.setDate(start.getDate() - (range === 'today' ? 0 : range === '7d' ? 6 : 29))
  return start.getTime()
}
