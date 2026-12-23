import type { UISlice } from '@/store/slices/ui/ui-slice-contract'
import type { AppState } from '@/store/types'
import { isWorkspaceBoardAvailable } from '../../../../shared/settings/workspace-board-availability'
import { selectWorkspaceListOpen } from './app-rail-layout'

export function selectWorkspacesRailItemActive(state: Pick<UISlice, 'activeView'>): boolean {
  return state.activeView === 'terminal'
}

/**
 * Whether the rail shows the Workspace board toggle: the Workspaces list is in front and the board is enabled.
 */
export function selectWorkspaceBoardSlotShown(
  state: Pick<AppState, 'settings'> &
    Pick<UISlice, 'activeView'> &
    Parameters<typeof selectWorkspaceListOpen>[0]
): boolean {
  return (
    selectWorkspacesRailItemActive(state) &&
    selectWorkspaceListOpen(state) &&
    isWorkspaceBoardAvailable(state.settings)
  )
}
