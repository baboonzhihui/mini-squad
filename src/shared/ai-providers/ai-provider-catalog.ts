// The AI providers Settings installs and uninstalls. One provider can hold several agents of the same
// maker (OpenCode 1 and 2) and the usage meter its accounts feed; every other agent is its own provider.
import type { TuiAgent } from '../agent-launch/catalog/tui-agent'
import {
  ALL_TUI_AGENTS,
  TUI_AGENT_DISPLAY_NAMES
} from '../agent-launch/catalog/tui-agent-display-names'
import { BOT_AGENTS } from '../bots/bot-agents'
import type { ProviderRateLimits } from '../agent-usage/rate-limits/rate-limit-types'

export type AiProviderUsage = ProviderRateLimits['provider']

export type AiProvider = {
  /** Its first agent's id. */
  id: TuiAgent
  name: string
  agents: readonly TuiAgent[]
  usage?: AiProviderUsage
  /** What it is mainly for: running bots, reading a plan's usage, or a command line in a workspace. */
  kind: 'bot' | 'usage' | 'cli'
}

const GROUPED_PROVIDERS: readonly {
  agents: readonly [TuiAgent, ...TuiAgent[]]
  name?: string
  usage?: AiProviderUsage
}[] = [
  { agents: ['claude', 'claude-agent-teams'], usage: 'claude' },
  { agents: ['codex'], usage: 'codex' },
  { agents: ['antigravity'], usage: 'antigravity' },
  { agents: ['opencode', 'opencode2'], usage: 'opencode-go' },
  { agents: ['cursor'], usage: 'cursor' },
  { agents: ['dsh'], name: 'DeepSeek', usage: 'deepseek' },
  { agents: ['minimax-code'], name: 'MiniMax', usage: 'minimax' },
  { agents: ['zcode'], name: 'GLM Coding Plan', usage: 'zcode' },
  { agents: ['copilot'], usage: 'copilot' },
  { agents: ['grok'], usage: 'grok' },
  { agents: ['gemini'], usage: 'gemini' },
  { agents: ['kimi'], usage: 'kimi' },
  { agents: ['muse'], usage: 'muse' },
  { agents: ['qoder', 'qoder-cn'], name: 'Qoder' }
]

const isBotAgentId = (agent: TuiAgent): boolean => BOT_AGENTS.some((entry) => entry === agent)

export const AI_PROVIDERS: readonly AiProvider[] = [
  ...GROUPED_PROVIDERS,
  ...ALL_TUI_AGENTS.filter(
    (agent) => !GROUPED_PROVIDERS.some((group) => group.agents.includes(agent))
  ).map((agent) => ({ agents: [agent] as const, name: undefined, usage: undefined }))
].map(({ agents, name, usage }) => ({
  id: agents[0],
  name: name ?? TUI_AGENT_DISPLAY_NAMES[agents[0]],
  agents,
  ...(usage ? { usage } : {}),
  kind: agents.some(isBotAgentId) ? 'bot' : usage ? 'usage' : 'cli'
}))

/** The provider `agent` belongs to; every agent has one. */
export function aiProviderOfAgent(agent: string): AiProvider | undefined {
  return AI_PROVIDERS.find((provider) => provider.agents.some((id) => id === agent))
}

export function aiProviderById(id: string): AiProvider | undefined {
  return AI_PROVIDERS.find((provider) => provider.id === id)
}

export function aiProviderOfUsage(usage: AiProviderUsage): AiProvider | undefined {
  return AI_PROVIDERS.find((provider) => provider.usage === usage)
}
