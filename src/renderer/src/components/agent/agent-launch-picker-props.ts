import type { ReactNode } from 'react'
import type { NewTabAgentMenuModel } from './launch-menu/new-tab-agent-menu-model'
import type { AgentPickerRailVariant } from './AgentPickerAgentRail'
import type { AgentPickerChoice } from './agent-picker-search-rows'
import type {
  AgentPickerDraft,
  AgentPickerEntry
} from '../../../../shared/agent-launch/picker/agent-launch-picker'

export type AgentLaunchPickerProps = {
  model: NewTabAgentMenuModel
  entries?: AgentPickerEntry[]
  triggerLabel?: string
  /** Muted after triggerLabel, as the launch summary follows an agent's name. */
  triggerDetail?: string
  /** In place of the agent's icon, with triggerLabel, for a choice that names no agent: the
   *  label reads muted, as a placeholder. */
  triggerIcon?: ReactNode
  /** Model already resolved by the owning settings page, for the trigger summary only. */
  defaultModelLabel?: string
  /** `quiet`: bare text naming the model, for a chat's input box. */
  inline?: boolean | 'quiet'
  align?: 'start' | 'end'
  draftScope?: object
  worktreeId?: string
  value?: AgentPickerDraft
  draftForEntry?: (entry: AgentPickerEntry) => AgentPickerDraft
  agent: AgentPickerEntry['agent'] | null
  disabled?: boolean
  /** Agents only: no models, effort or Open as. */
  setupDisabled?: boolean
  /** Apply agent tabs directly and omit the launch surface footer. */
  selectAgentOnTab?: boolean
  variant?: AgentPickerRailVariant
  portalContainer?: HTMLElement | null
  emptyLabel?: string
  /** True when this launch is the terminal, so the closed field says "(CLI)". */
  cli?: boolean
  /** Non-agent choices, shown as full-width rows under the agents (`leading`: over them) and
   *  listed by search. */
  choices?: readonly AgentPickerChoice[]
  onSelectBlankTerminal?: () => void
  onTriggerEnter?: () => void
  onOpenChange?: (open: boolean) => void
  /** Supplied entries own their catalogs; this says which agent's menu the user is viewing. */
  onCatalogOpen?: (agent: AgentPickerEntry['agent']) => void
  /** The saved default; with onSetDefault, right-clicking the selected field or an agent offers "Set as default". */
  defaultAgent?: AgentPickerEntry['agent'] | 'blank' | null
  onSetDefault?: (agent: AgentPickerEntry['agent'] | 'blank') => void
  /** Settings forms: the picked agent's Permissions and Arguments, as fields under the picker. */
  launchDefaults?: boolean
  /** Renders those fields here instead, e.g. full width under a narrow picker column. */
  launchDefaultsContainer?: HTMLElement | null
  /** Shown instead of falling back to another agent when `agent` is absent from `entries`. */
  unavailableAgentMessage?: string
  onPick: (
    agent: AgentPickerEntry['agent'],
    draft?: AgentPickerDraft,
    entry?: AgentPickerEntry,
    surface?: AgentPickerDraft['surface'],
    /** The user chose the draft's permission, even one it already showed. */
    permissionPicked?: boolean
  ) => void
}
