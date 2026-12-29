import type { TuiAgent } from './tui-agent'

/** An agent whose newer version replaces it wherever both can run. */
const SUPERSEDED_BY: ReadonlyMap<string, TuiAgent> = new Map([['opencode', 'opencode2']])

/** `agent`, or the newer version that takes its place among the `usable` ones. */
export function currentAgentVersion(
  agent: string | null | undefined,
  usable: readonly string[]
): string | undefined {
  const newer = agent ? SUPERSEDED_BY.get(agent) : undefined
  return newer !== undefined && usable.includes(newer) ? newer : (agent ?? undefined)
}

/** What to offer: no agent whose newer version is usable here, but the one in use (`kept`) stays. */
export function withoutSupersededAgents<T>(
  items: readonly T[],
  agentOf: (item: T) => string,
  usable: (item: T) => boolean,
  kept?: string | null
): T[] {
  const ready = new Set(items.filter(usable).map(agentOf))
  return items.filter((item) => {
    const agent = agentOf(item)
    const newer = SUPERSEDED_BY.get(agent)
    return agent === kept || newer === undefined || !ready.has(newer)
  })
}
