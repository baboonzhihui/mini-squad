// What groups and their bots used, for Settings and for an AI asking: one report, one meaning.
import * as z from 'zod'
import {
  addSessionTokens,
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
    since: z.number().nonnegative(),
    /** Now when absent. */
    until: z.number().nonnegative().optional()
  })
)
export type BotGroupUsageQuery = z.infer<typeof BotGroupUsageQuerySchema>

export type BotUsageTokens = SessionTokens & {
  /** Everything sent in: fresh, read from the cache and written to it. */
  inputTokens: number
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
  gaps: BotUsageGap[]
}

export type BotGroupUsage = {
  id: string
  name: string
  tokens: BotUsageTokens | null
  members: BotUsageMember[]
  gaps: BotUsageGap[]
}

export type BotGroupUsageReport = {
  since: number
  until: number
  /** All of `groups` together. */
  tokens: BotUsageTokens | null
  groups: BotGroupUsage[]
}

export function botUsageTokens(tokens: SessionTokens): BotUsageTokens {
  const { calls, freshInputTokens, cacheReadTokens, cacheWriteTokens, outputTokens } = tokens
  const inputTokens = freshInputTokens + cacheReadTokens + (cacheWriteTokens ?? 0)
  return {
    calls,
    inputTokens,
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
