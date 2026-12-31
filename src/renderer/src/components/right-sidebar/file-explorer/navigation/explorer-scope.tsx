// Points the file explorer at a worktree other than the page's own: a group's page shows the code its
// group works in, while what is opened from it lands on the group's page.
import { createContext, useCallback, useContext } from 'react'
import { useAppStore } from '@/store/index'
import type { AppState } from '@/store/types'

export type ExplorerScope = {
  worktreeId: string
  /** The workspace whose tabs take opened files and terminals. */
  placementWorkspaceId: string
}

const ExplorerScopeContext = createContext<ExplorerScope | null>(null)

export const ExplorerScopeProvider = ExplorerScopeContext.Provider

export function useExplorerScope(): ExplorerScope | null {
  return useContext(ExplorerScopeContext)
}

/** The worktree the explorer shows: its scope's, else the page's. */
export function useExplorerWorktreeId(): string | null {
  const scope = useExplorerScope()
  const activeWorktreeId = useAppStore((s) => s.activeWorktreeId)
  return scope?.worktreeId ?? activeWorktreeId
}

/** `openFile`, landing on the explorer's own page. */
export function useExplorerOpenFile(): AppState['openFile'] {
  const openFile = useAppStore((s) => s.openFile)
  const placementWorkspaceId = useExplorerScope()?.placementWorkspaceId
  const placed = useCallback<AppState['openFile']>(
    (file, options) => openFile(file, { ...options, placementWorkspaceId }),
    [openFile, placementWorkspaceId]
  )
  return placementWorkspaceId ? placed : openFile
}
