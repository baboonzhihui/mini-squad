// Whether a provider is installed is read from `disabledTuiAgents` alone, so every launch, menu, hook and
// paired client that already honors that list follows an install or uninstall without a second state.
import {
  isTuiAgentEnabled,
  normalizeDisabledTuiAgents
} from '../agent-launch/catalog/tui-agent-selection'
import type { TuiAgent } from '../agent-launch/catalog/tui-agent'
import { isTuiAgent } from '../agent-launch/catalog/tui-agent-config'
import type { GlobalSettings } from '../settings/global-settings-types'
import {
  AI_PROVIDERS,
  aiProviderById,
  aiProviderOfAgent,
  aiProviderOfUsage,
  type AiProvider,
  type AiProviderUsage
} from './ai-provider-catalog'

export type AiProviderSettings = Pick<
  GlobalSettings,
  'defaultTuiAgent' | 'disabledTuiAgents' | 'aiProviderHiddenAgents' | 'aiProvidersReviewed'
>

type DisabledAgents = Iterable<unknown> | null | undefined

export function isAiProviderInstalled(
  provider: Pick<AiProvider, 'agents'>,
  disabled: DisabledAgents
): boolean {
  return provider.agents.some((agent) => isTuiAgentEnabled(agent, disabled))
}

/** Whether the provider behind a usage meter is installed. */
export function isUsageProviderInstalled(usage: AiProviderUsage, disabled: DisabledAgents) {
  const provider = aiProviderOfUsage(usage)
  return provider === undefined || isAiProviderInstalled(provider, disabled)
}

export function installAiProviderUpdate(
  settings: Partial<AiProviderSettings>,
  id: string
): Partial<AiProviderSettings> {
  const provider = aiProviderById(id)
  const disabled = normalizeDisabledTuiAgents(settings.disabledTuiAgents)
  if (!provider || isAiProviderInstalled(provider, disabled)) {
    return {}
  }
  const remembered = normalizeDisabledTuiAgents(settings.aiProviderHiddenAgents)
  const stillHidden = provider.agents.filter((agent) => remembered.includes(agent))
  const hidden = stillHidden.length < provider.agents.length ? stillHidden : []
  return {
    disabledTuiAgents: [...disabled.filter((agent) => !provider.agents.includes(agent)), ...hidden],
    aiProviderHiddenAgents: remembered.filter((agent) => !provider.agents.includes(agent))
  }
}

/** `agent` usable: its provider installed, and the agent itself not hidden. */
export function enableAgentUpdate(
  settings: Partial<AiProviderSettings>,
  agent: TuiAgent
): Partial<AiProviderSettings> {
  const provider = aiProviderOfAgent(agent)
  const installed = provider ? installAiProviderUpdate(settings, provider.id) : {}
  const disabled = normalizeDisabledTuiAgents(
    installed.disabledTuiAgents ?? settings.disabledTuiAgents
  )
  return disabled.includes(agent)
    ? { ...installed, disabledTuiAgents: disabled.filter((entry) => entry !== agent) }
    : installed
}

/** What a settings write does to the agents in use: choosing a default agent (first-run setup, a phone,
 *  the CLI) installs its provider. */
export function agentAvailabilityUpdate(
  settings: Partial<AiProviderSettings>,
  updates: Partial<AiProviderSettings>
): Partial<AiProviderSettings> {
  if ('disabledTuiAgents' in updates) {
    return { disabledTuiAgents: normalizeDisabledTuiAgents(updates.disabledTuiAgents) }
  }
  return isTuiAgent(updates.defaultTuiAgent)
    ? enableAgentUpdate(settings, updates.defaultTuiAgent)
    : {}
}

export function uninstallAiProviderUpdate(
  settings: Partial<AiProviderSettings>,
  id: string
): Partial<AiProviderSettings> {
  const provider = aiProviderById(id)
  const disabled = normalizeDisabledTuiAgents(settings.disabledTuiAgents)
  if (!provider || !isAiProviderInstalled(provider, disabled)) {
    return {}
  }
  return {
    disabledTuiAgents: [...new Set([...disabled, ...provider.agents])],
    // An agent of it that was already hidden stays hidden when the provider comes back.
    aiProviderHiddenAgents: [
      ...normalizeDisabledTuiAgents(settings.aiProviderHiddenAgents).filter(
        (agent) => !provider.agents.includes(agent)
      ),
      ...provider.agents.filter((agent) => disabled.includes(agent))
    ],
    ...(provider.agents.some((agent) => agent === settings.defaultTuiAgent)
      ? { defaultTuiAgent: null }
      : {})
  }
}

export function unreviewedAiProviders(settings: Partial<AiProviderSettings>): AiProvider[] {
  const reviewed = new Set<string>(settings.aiProvidersReviewed ?? [])
  return AI_PROVIDERS.filter((provider) => !reviewed.has(provider.id))
}

/** Sorts providers never sorted on this host: one in use stays installed, any other becomes available to
 *  install. Each is sorted once, so running it again changes nothing the owner chose since. */
export function reviewAiProvidersUpdate(
  settings: Partial<AiProviderSettings>,
  agentsInUse: ReadonlySet<string>
): Partial<AiProviderSettings> {
  const unreviewed = unreviewedAiProviders(settings)
  if (unreviewed.length === 0) {
    return {}
  }
  let next: Partial<AiProviderSettings> = { ...settings }
  for (const provider of unreviewed) {
    if (!provider.agents.some((agent) => agentsInUse.has(agent))) {
      next = { ...next, ...uninstallAiProviderUpdate(next, provider.id) }
    }
  }
  return {
    disabledTuiAgents: normalizeDisabledTuiAgents(next.disabledTuiAgents),
    aiProviderHiddenAgents: normalizeDisabledTuiAgents(next.aiProviderHiddenAgents),
    aiProvidersReviewed: [
      ...(settings.aiProvidersReviewed ?? []),
      ...unreviewed.map((provider) => provider.id)
    ]
  }
}

/** A saved id list, whatever a hand-edited or newer profile holds there. */
export function normalizeAiProvidersReviewed(value: unknown): string[] {
  return Array.isArray(value)
    ? [...new Set(value.filter((id): id is string => typeof id === 'string'))]
    : []
}

export type AiProviderBotUse = { id: string; name: string }

export type AiProviderState = {
  id: TuiAgent
  installed: boolean
  /** Bots on this host that run on it: they hold it installed. */
  bots: AiProviderBotUse[]
  /** Automations that aren't a bot's and start one of its agents. */
  automations: number
  /** Whether a login or key for it was found here; absent where that can't be told. */
  signedIn?: boolean
  /** Squad itself keeps a login or key for it, which uninstalling can clear. */
  savedSignIn: boolean
}

export type AiProvidersReply = { providers: AiProviderState[] }

export type UninstallAiProviderReply =
  | { status: 'uninstalled'; clearFailed?: string }
  | { status: 'in-use'; bots: AiProviderBotUse[] }
