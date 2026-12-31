// Tokens read for named engine conversations, in one meaning for every engine: input splits into
// fresh, cache-read and cache-write tokens that never overlap, and output includes reasoning.
import * as z from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'

export const SESSION_USAGE_CALL = 'sessions:readUsage'

export const SessionUsageRequestSchema = lazyZodSchema(() =>
  z.object({
    sources: z
      .array(z.object({ agent: z.string().max(64), nativeId: z.string().min(1).max(256) }))
      .max(5_000),
    since: z.number().nonnegative(),
    until: z.number().nonnegative()
  })
)
export type SessionUsageRequest = z.infer<typeof SessionUsageRequestSchema>
export type SessionUsageSource = SessionUsageRequest['sources'][number]

export type SessionTokens = {
  /** Requests to the model. */
  calls: number
  freshInputTokens: number
  cacheReadTokens: number
  /** Null when the engine doesn't say. */
  cacheWriteTokens: number | null
  outputTokens: number
}

/** Why a prompt that should have been read from the cache mostly wasn't. */
export const SESSION_CACHE_MISS_REASONS = [
  'model-changed',
  'idle',
  'context-cut',
  'unknown'
] as const
export type SessionCacheMiss = {
  reason: (typeof SESSION_CACHE_MISS_REASONS)[number]
  /** Since the conversation's call before it. */
  gapMs: number
  previousModel: string | null
}

/** One request to a model, with what the calls before it say about it. */
export type SessionUsageCall = Omit<SessionTokens, 'calls'> & {
  at: number
  model: string | null
  /** When its conversation began; a subagent's is a conversation of its own. */
  threadAt: number
  subagent?: true
  /** Opened its conversation, so nothing could be cached for it yet. */
  first?: true
  miss?: SessionCacheMiss
  /** The engine never reported a cache read for this model, so a miss can't be told. */
  cacheUntold?: true
}

/** `unsupported`: the engine keeps no token counts here. `not-found`: its record is gone. */
export type SessionUsageGap = 'unsupported' | 'not-found' | 'unreadable'
export type SessionUsageResult = { calls: SessionUsageCall[] } | { gap: SessionUsageGap }

/** One result per source, in order. */
export type SessionUsageResponse = SessionUsageResult[]

export function addSessionTokens(left: SessionTokens, right: SessionTokens): SessionTokens {
  // No calls is a true zero, and must not turn the other side's unknown into one.
  if (left.calls === 0 || right.calls === 0) {
    return left.calls === 0 ? right : left
  }
  return {
    calls: left.calls + right.calls,
    freshInputTokens: left.freshInputTokens + right.freshInputTokens,
    cacheReadTokens: left.cacheReadTokens + right.cacheReadTokens,
    cacheWriteTokens:
      left.cacheWriteTokens === null && right.cacheWriteTokens === null
        ? null
        : (left.cacheWriteTokens ?? 0) + (right.cacheWriteTokens ?? 0),
    outputTokens: left.outputTokens + right.outputTokens
  }
}

export function sessionCallTokens({
  freshInputTokens,
  cacheReadTokens,
  cacheWriteTokens,
  outputTokens
}: Omit<SessionTokens, 'calls'>): SessionTokens {
  return { calls: 1, freshInputTokens, cacheReadTokens, cacheWriteTokens, outputTokens }
}

export const sessionInputTokens = (
  tokens: Pick<SessionTokens, 'freshInputTokens' | 'cacheReadTokens' | 'cacheWriteTokens'>
): number => tokens.cacheReadTokens + sessionUncachedTokens(tokens)

/** Input the cache didn't serve: fresh, or written to it. */
export const sessionUncachedTokens = (
  tokens: Pick<SessionTokens, 'freshInputTokens' | 'cacheWriteTokens'>
): number => tokens.freshInputTokens + (tokens.cacheWriteTokens ?? 0)
