import type { AgentLaunchSettingsMutation } from '../../../../shared/agent-launch/choices/agent-launch-settings'

export type AgentLaunchSettingsOwner = {
  environmentId: string
  pairingRevision?: number
  runtimeId?: string
}

type SettingsListener = (
  owner: AgentLaunchSettingsOwner,
  mutation?: AgentLaunchSettingsMutation
) => void

const listeners = new Set<SettingsListener>()

export function subscribeHostAgentLaunchSettings(listener: SettingsListener): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

export function publishHostAgentLaunchSettingsChange(
  owner: AgentLaunchSettingsOwner,
  mutation?: AgentLaunchSettingsMutation
): void {
  listeners.forEach((listener) => listener(owner, mutation))
}
