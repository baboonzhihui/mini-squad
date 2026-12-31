import {
  sessionInputTokens,
  type SessionCacheMiss,
  type SessionTokens
} from '../../../shared/agent-usage/session-usage'

/** Below this a miss costs too little to matter. */
const LEAST_INPUT = 20_000
/** For engines that don't say how long they keep a prompt. */
export const UNSTATED_CACHE_LIFETIME_MS = 10 * 60_000

type Call = Omit<SessionTokens, 'calls'> & { at: number; model: string | null }

/** A call whose prompt mostly came from outside the cache though `previous` had just sent it. */
export function sessionCacheMiss(
  call: Call,
  previous: Call,
  lifetimeMs: number
): SessionCacheMiss | null {
  const input = sessionInputTokens(call)
  if (input <= LEAST_INPUT || call.cacheReadTokens >= input / 2) {
    return null
  }
  const gapMs = Math.max(0, call.at - previous.at)
  const changed = call.model !== null && previous.model !== null && call.model !== previous.model
  return {
    gapMs,
    previousModel: previous.model,
    reason: changed
      ? 'model-changed'
      : gapMs >= lifetimeMs
        ? 'idle'
        : // A prompt only grows, unless what came before was summed up or dropped.
          input < sessionInputTokens(previous) * 0.9
          ? 'context-cut'
          : 'unknown'
  }
}
