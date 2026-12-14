import type { NewTabAgentMenuModel } from '@/components/agent/launch-menu/new-tab-agent-menu-model'
import type { AgentPickerEntry } from '../../../../../../shared/agent-launch/picker/agent-launch-picker'

export function commitMessagePickerModel(entries: AgentPickerEntry[]): NewTabAgentMenuModel {
  const detectedIds = entries.map((entry) => entry.agent)
  return {
    state: 'settled',
    rows: entries.flatMap((entry) => entry.rows),
    detection: {
      detectedIds,
      isLoading: false,
      detectionFailed: false,
      isRefreshing: false,
      needsServerUpdate: false,
      refresh: async () => detectedIds
    }
  }
}
