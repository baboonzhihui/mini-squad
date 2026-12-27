import type { SessionTokens, SessionUsageResult } from '../../../shared/agent-usage/session-usage'
import { addSessionTokens } from '../../../shared/agent-usage/session-usage'

/** One request to a model. */
export type SessionUsageEvent = Omit<SessionTokens, 'calls'> & {
  /** Names the request in every file that holds a copy of it; null when nothing does. */
  key: string | null
  at: number
  model: string | null
}

/** Reads the conversations `ids`; one whose record isn't there is left out. */
export type SessionUsageReader = (
  ids: readonly string[]
) => Promise<ReadonlyMap<string, readonly SessionUsageEvent[]>>

/** Sums per conversation and model. A request copied into several conversations counts in the first. */
export function sumSessionUsage(
  ids: readonly string[],
  events: ReadonlyMap<string, readonly SessionUsageEvent[]>,
  { since, until }: { since: number; until: number }
): SessionUsageResult[] {
  const counted = new Set<string>()
  return ids.map((id) => {
    const own = events.get(id)
    if (!own) {
      return { gap: 'not-found' }
    }
    const byModel = new Map<string | null, SessionTokens>()
    for (const { key, at, model, ...tokens } of own) {
      if (key !== null) {
        if (counted.has(key)) {
          continue
        }
        counted.add(key)
      }
      if (at >= since && at < until) {
        const one = { calls: 1, ...tokens }
        const sum = byModel.get(model)
        byModel.set(model, sum ? addSessionTokens(sum, one) : one)
      }
    }
    return { rows: [...byModel].map(([model, tokens]) => ({ model, ...tokens })) }
  })
}
