// Installing and uninstalling AI providers on this host, and sorting an existing profile's once.
import {
  enableAgentUpdate,
  installAiProviderUpdate,
  isAiProviderInstalled,
  reviewAiProvidersUpdate,
  uninstallAiProviderUpdate,
  unreviewedAiProviders,
  type AiProviderBotUse,
  type AiProviderState,
  type AiProvidersReply,
  type UninstallAiProviderReply
} from '../../shared/ai-providers/ai-provider-installation'
import {
  AI_PROVIDERS,
  aiProviderById,
  type AiProvider
} from '../../shared/ai-providers/ai-provider-catalog'
import { InvalidArgumentError } from '../runtime/rpc/rpc-argument-errors'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { clearSavedAiProviderSignIn } from './ai-provider-sign-in-clear'
import { readOwnAiProviderSignIns, readSavedAiProviderSignIns } from './ai-provider-sign-ins'
import { readAgentsInUse } from './ai-providers-in-use'

function requireProvider(id: string): AiProvider {
  const provider = aiProviderById(id)
  if (!provider) {
    throw new InvalidArgumentError(`Unknown AI provider: ${id}`)
  }
  return provider
}

function botsOn(runtime: OrcaRuntimeService, provider: AiProvider): AiProviderBotUse[] {
  return (runtime.requireStore().getBots?.() ?? [])
    .filter((bot) => provider.agents.some((agent) => agent === bot.agent))
    .map(({ id, name }) => ({ id, name }))
}

export async function readAiProviders(runtime: OrcaRuntimeService): Promise<AiProvidersReply> {
  const settings = runtime.requireStore().getSettings()
  const installed = AI_PROVIDERS.filter((provider) =>
    isAiProviderInstalled(provider, settings.disabledTuiAgents)
  )
  const [saved, own] = await Promise.all([
    readSavedAiProviderSignIns(settings),
    // Only an installed provider's own files are read: an uninstalled one is left alone.
    readOwnAiProviderSignIns(new Set(installed.map(({ id }) => id)))
  ])
  const automations = runtime.requireStore().listAutomations?.() ?? []
  return {
    providers: AI_PROVIDERS.map((provider): AiProviderState => {
      const savedSignIn = saved.get(provider.id) === true
      const ownSignIn = own.get(provider.id)
      return {
        id: provider.id,
        installed: installed.includes(provider),
        bots: botsOn(runtime, provider),
        automations: automations.filter(
          ({ agentId, bot }) => !bot && provider.agents.some((agent) => agent === agentId)
        ).length,
        savedSignIn,
        ...(savedSignIn
          ? { signedIn: true }
          : typeof ownSignIn === 'boolean'
            ? { signedIn: ownSignIn }
            : {})
      }
    })
  }
}

export async function installAiProvider(
  runtime: OrcaRuntimeService,
  id: string,
  agent?: string
): Promise<void> {
  const wanted = requireProvider(id).agents.find((entry) => entry === agent)
  await runtime.updateClientAiProviders((settings) =>
    wanted ? enableAgentUpdate(settings, wanted) : installAiProviderUpdate(settings, id)
  )
}

export async function uninstallAiProvider(
  runtime: OrcaRuntimeService,
  id: string,
  clearSignIn: boolean
): Promise<UninstallAiProviderReply> {
  const provider = requireProvider(id)
  let bots: AiProviderBotUse[] = []
  await runtime.updateClientAiProviders((settings) => {
    // Read with the write, so a bot made meanwhile still holds its provider.
    bots = botsOn(runtime, provider)
    return bots.length > 0 ? {} : uninstallAiProviderUpdate(settings, id)
  })
  if (bots.length > 0) {
    return { status: 'in-use', bots }
  }
  if (clearSignIn) {
    try {
      await clearSavedAiProviderSignIn(runtime, provider.id)
    } catch (error) {
      return {
        status: 'uninstalled',
        clearFailed: error instanceof Error ? error.message : String(error)
      }
    }
  }
  return { status: 'uninstalled' }
}

/** Sorts the providers this host never sorted. A host whose accounts a desktop keeps (WSL) can't tell
 *  what is signed in, so everything stays installed there until its owner chooses. */
export async function reviewAiProviders(runtime: OrcaRuntimeService): Promise<void> {
  const store = runtime.requireStore()
  if (
    unreviewedAiProviders(store.getSettings()).length === 0 ||
    runtime.getUsageRateLimits() === null
  ) {
    return
  }
  const agentsInUse = await readAgentsInUse(store)
  await runtime.updateClientAiProviders((settings) => {
    for (const bot of store.getBots?.() ?? []) {
      agentsInUse.add(bot.agent)
    }
    if (settings.defaultTuiAgent) {
      agentsInUse.add(settings.defaultTuiAgent)
    }
    return reviewAiProvidersUpdate(settings, agentsInUse)
  })
}

/** At start, without holding it up; a failed run changes nothing and the next start tries again. */
export function reviewAiProvidersInBackground(runtime: OrcaRuntimeService): void {
  void reviewAiProviders(runtime).catch((error: unknown) => {
    console.warn('[ai-providers] could not sort the AI providers in use', error)
  })
}
