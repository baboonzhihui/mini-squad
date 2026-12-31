import React, { Suspense } from 'react'
import { lazyWithRetry as lazy } from '@/app-shell/startup/lazy-with-retry'
import { useBotGroups } from '@/lib/bot-group-list'
import { useAppStore } from '@/store'
import {
  selectFolderWorkspaces,
  selectWorktreesByRepo
} from '@/store/workspaces/catalog/workspace-record-fields'
import { hasAnyArchivedWorkspace } from './archived-workspace-list'

const ArchivedWorkspacesSectionSurface = lazy(() => import('./ArchivedWorkspacesSectionSurface'))

/** Collapsed list of archived workspaces under the workspace list, each with a Restore action. */
const ArchivedWorkspacesSection = React.memo(function ArchivedWorkspacesSection() {
  const botGroups = useBotGroups()
  const hasArchived = useAppStore((state) =>
    hasAnyArchivedWorkspace({
      repos: state.repos,
      worktreesByRepo: selectWorktreesByRepo(state),
      folderWorkspaces: selectFolderWorkspaces(state),
      projectGroups: state.projectGroups,
      botGroups
    })
  )
  if (!hasArchived) {
    return null
  }
  return (
    <Suspense fallback={null}>
      <ArchivedWorkspacesSectionSurface />
    </Suspense>
  )
})

export default ArchivedWorkspacesSection
