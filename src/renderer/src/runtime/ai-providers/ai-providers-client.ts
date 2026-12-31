// A host's AI providers (`aiProviders.*`): what is installed there, and installing or uninstalling one.
import { useAppStore } from '@/store/index'
import type {
  AiProvidersReply,
  UninstallAiProviderReply
} from '../../../../shared/ai-providers/ai-provider-installation'
import type { TuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent'
import type { RuntimeClientTarget } from '../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { publishHostAgentLaunchSettingsChange } from '../agent-launch-settings/agent-launch-settings-changes'
import { getRuntimeEnvironmentRevision } from '../rpc/environment-revisions/runtime-environment-revision'
import { callRuntimeRpc } from '../rpc/calls/runtime-rpc-call'
import { RuntimeRpcCallError } from '../rpc/calls/runtime-rpc-result'

const listeners = new Set<() => void>()

/** Heard after this window installs or uninstalls a provider on any host. */
export function onAiProvidersChanged(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Null on a host too old to install and uninstall providers. */
export async function readAiProviders(
  target: RuntimeClientTarget
): Promise<AiProvidersReply | null> {
  try {
    return await callRuntimeRpc<AiProvidersReply>(target, 'aiProviders.list', undefined)
  } catch (error) {
    if (error instanceof RuntimeRpcCallError && error.code === 'method_not_found') {
      return null
    }
    throw error
  }
}

async function publishChange(target: RuntimeClientTarget): Promise<void> {
  if (target.kind === 'environment') {
    const { environmentId } = target
    publishHostAgentLaunchSettingsChange({
      environmentId,
      pairingRevision: getRuntimeEnvironmentRevision(environmentId)
    })
  } else {
    await useAppStore.getState().fetchSettings({ deferOwnerWorktreeVisibilityDefaults: true })
    // Detection skips agents that weren't installed here, so a new one is looked for now.
    void useAppStore.getState().refreshDetectedAgents()
  }
  listeners.forEach((listener) => listener())
}

export async function installAiProvider(
  target: RuntimeClientTarget,
  id: TuiAgent,
  agent?: TuiAgent
): Promise<void> {
  await callRuntimeRpc(target, 'aiProviders.install', { id, ...(agent ? { agent } : {}) })
  await publishChange(target)
}

export async function uninstallAiProvider(
  target: RuntimeClientTarget,
  id: TuiAgent,
  clearSignIn: boolean
): Promise<UninstallAiProviderReply> {
  const reply = await callRuntimeRpc<UninstallAiProviderReply>(target, 'aiProviders.uninstall', {
    id,
    clearSignIn
  })
  await publishChange(target)
  return reply
}
