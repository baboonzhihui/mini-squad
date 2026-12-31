import { haveSameDisabledTuiAgents } from '../../../../shared/agent-launch/catalog/tui-agent-selection'
import {
  projectAgentLaunchSettings,
  type AgentLaunchSettings,
  type AgentLaunchSettingsSource
} from '../../../../shared/agent-launch/choices/agent-launch-settings'
import { hermesLaunchNeedsPlugin } from '../../../hermes/hermes-arguments-profile'
import type { RuntimeStore } from '../../construction/runtime-store-contract'
import { agentLaunchSettingsRollbackUpdates } from '../../terminal/launch/agent-launch-settings-rollback'

/** Saves `compute`'s launch settings durably, taking back only what it wrote when that fails. */
export async function commitAgentLaunchSettings(
  store: Pick<RuntimeStore, 'getSettings' | 'updateSettings' | 'runDurableMutation'> | null,
  compute: (settings: AgentLaunchSettingsSource) => AgentLaunchSettingsSource
): Promise<{
  settings: AgentLaunchSettings
  reconcileHooks: boolean
  reconcileHermesHooks: boolean
}> {
  if (!store?.getSettings || !store.updateSettings || !store.runDurableMutation) {
    throw new Error('runtime_unavailable')
  }
  const applySettings = store.updateSettings.bind(store)
  return store.runDurableMutation(() => {
    const before = store.getSettings()
    const updates = compute(before)
    applySettings(updates, { notifyListeners: true })
    const applied = store.getSettings()
    return {
      value: {
        settings: projectAgentLaunchSettings(applied, process.platform),
        reconcileHooks:
          updates.disabledTuiAgents !== undefined &&
          !haveSameDisabledTuiAgents(before.disabledTuiAgents, applied.disabledTuiAgents),
        reconcileHermesHooks: hermesLaunchNeedsPlugin(before, applied)
      },
      rollback: () => {
        const rollback = agentLaunchSettingsRollbackUpdates(
          before,
          applied,
          store.getSettings(),
          updates
        )
        if (Object.keys(rollback).length > 0) {
          applySettings(rollback, { notifyListeners: true })
        }
      }
    }
  })
}
