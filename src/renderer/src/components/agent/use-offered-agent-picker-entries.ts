import { useMemo } from 'react'
import type { AgentPickerEntry } from '../../../../shared/agent-launch/picker/agent-launch-picker'
import { offeredAgentPickerEntries } from '../../../../shared/agent-launch/picker/agent-launch-picker-listing'

/** `entries` without an agent its newer version replaces here; the one in use stays. */
export function useOfferedAgentPickerEntries(
  entries: AgentPickerEntry[],
  kept?: string | null
): AgentPickerEntry[] {
  return useMemo(() => offeredAgentPickerEntries(entries, kept), [entries, kept])
}
