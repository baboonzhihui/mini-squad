import type {
  SessionTokens,
  SessionUsageCall,
  SessionUsageResult
} from '../../../shared/agent-usage/session-usage'
import { sessionCacheMiss, UNSTATED_CACHE_LIFETIME_MS } from './session-cache-miss'

/** One request to a model. */
export type SessionUsageEvent = Omit<SessionTokens, 'calls'> & {
  /** Names the request in every file that holds a copy of it; null when nothing does. */
  key: string | null
  /** The conversation that sent it: the one asked about, or a subagent's of its own. */
  thread: string
  at: number
  model: string | null
  /** How long the engine said it keeps what this request cached. */
  cacheLifetimeMs?: number
}

/** Reads the conversations `ids`; one whose record isn't there is left out. */
export type SessionUsageReader = (
  ids: readonly string[]
) => Promise<ReadonlyMap<string, readonly SessionUsageEvent[]>>

type Judged = { event: SessionUsageEvent; call: SessionUsageCall }

/** One conversation's calls in order, each weighed against the one before it. */
function judgeThread(
  events: readonly SessionUsageEvent[],
  subagent: boolean,
  cachingModels: ReadonlySet<string | null>
): Judged[] {
  const ordered = events.toSorted((left, right) => left.at - right.at)
  let lifetimeMs = UNSTATED_CACHE_LIFETIME_MS
  return ordered.map((event, index) => {
    const { key: _key, thread: _thread, cacheLifetimeMs, ...tokens } = event
    const previous = ordered[index - 1]
    const told =
      cachingModels.has(event.model) || (previous && cachingModels.has(previous.model)) === true
    const miss = previous && told ? sessionCacheMiss(event, previous, lifetimeMs) : null
    lifetimeMs = cacheLifetimeMs ?? lifetimeMs
    return {
      event,
      call: {
        ...tokens,
        threadAt: ordered[0]!.at,
        ...(subagent ? { subagent } : {}),
        ...(previous ? {} : { first: true }),
        ...(miss ? { miss } : {}),
        ...(told ? {} : { cacheUntold: true })
      }
    }
  })
}

/** Each conversation's calls inside the window. A request copied into several conversations counts
 *  in the first, and still stands before the calls that followed it in the others. */
export function sessionUsageCalls(
  ids: readonly string[],
  events: ReadonlyMap<string, readonly SessionUsageEvent[]>,
  { since, until }: { since: number; until: number }
): SessionUsageResult[] {
  const cachingModels = new Set<string | null>()
  for (const own of events.values()) {
    for (const { cacheReadTokens, model } of own) {
      if (cacheReadTokens > 0) {
        cachingModels.add(model)
      }
    }
  }
  const counted = new Set<string>()
  return ids.map((id) => {
    const own = events.get(id)
    if (!own) {
      return { gap: 'not-found' }
    }
    const calls: SessionUsageCall[] = []
    for (const [thread, sent] of Map.groupBy(own, (event) => event.thread)) {
      for (const { event, call } of judgeThread(sent, thread !== id, cachingModels)) {
        if (event.key !== null) {
          if (counted.has(event.key)) {
            continue
          }
          counted.add(event.key)
        }
        if (call.at >= since && call.at < until) {
          calls.push(call)
        }
      }
    }
    return { calls }
  })
}
