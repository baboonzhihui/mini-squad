import { TUI_AGENT_FAVICON_DOMAINS } from '../../../../shared/agent-launch/catalog/tui-agent-favicon-domains'
import { TUI_AGENT_AUTO_PICK_ORDER } from '../../../../shared/agent-launch/catalog/tui-agent-selection'
import type { TuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent'
import { primaryAgentCatalogEntries } from './agent-catalog-entries-primary'
import { secondaryAgentCatalogEntries } from './agent-catalog-entries-secondary'
import type { AgentCatalogEntry } from './agent-catalog'

const AGENT_ORDER_RANK = new Map<TuiAgent, number>(
  TUI_AGENT_AUTO_PICK_ORDER.map((agent, index) => [agent, index])
)

function agentOrderRank(agent: TuiAgent): number {
  return AGENT_ORDER_RANK.get(agent) ?? AGENT_ORDER_RANK.size
}

export const SQUAD_KEPT_TUI_AGENTS: ReadonlySet<TuiAgent> = new Set([
  'claude',
  'claude-agent-teams',
  'codex',
  'antigravity',
  'opencode2',
  'opencode',
  'cursor'
])

export function buildAgentCatalogEntries(): AgentCatalogEntry[] {
  return [...primaryAgentCatalogEntries(), ...secondaryAgentCatalogEntries()]
    .filter((entry) => SQUAD_KEPT_TUI_AGENTS.has(entry.id))
    .sort((a, b) => agentOrderRank(a.id) - agentOrderRank(b.id))
    .map((entry) => {
      const faviconDomain = TUI_AGENT_FAVICON_DOMAINS[entry.id]
      return faviconDomain ? { ...entry, faviconDomain } : entry
    })
}
