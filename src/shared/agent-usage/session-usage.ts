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

/** `unsupported`: the engine keeps no token counts here. `not-found`: its record is gone. */
export type SessionUsageGap = 'unsupported' | 'not-found' | 'unreadable'
export type SessionUsageResult =
  | { rows: (SessionTokens & { model: string | null })[] }
  | { gap: SessionUsageGap }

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
