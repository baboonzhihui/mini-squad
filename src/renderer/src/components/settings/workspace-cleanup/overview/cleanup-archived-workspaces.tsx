import { useMemo } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import {
  selectArchivedWorkspaceItems,
  type ArchivedWorkspaceItem
} from '@/components/sidebar/archived-workspaces/archived-workspace-list'
import { setWorkspacesArchived } from '@/components/sidebar/archived-workspaces/set-workspace-archived'
import { runWorktreeDelete } from '@/components/sidebar/workspace-actions/deletion/delete-worktree-flow'
import { useAppStore } from '@/store'
import {
  selectFolderWorkspaces,
  selectWorktreesByRepo
} from '@/store/workspaces/catalog/workspace-record-fields'
import type { ExecutionHostId } from '../../../../../../shared/execution-host/execution-host'
import { CleanupAction, CleanupRow } from './cleanup-row'
import type { PendingWork } from './use-pending-work'

export function useArchivedWorkspaces(hostId: ExecutionHostId): ArchivedWorkspaceItem[] {
  const repos = useAppStore((state) => state.repos)
  const worktreesByRepo = useAppStore(selectWorktreesByRepo)
  const folderWorkspaces = useAppStore(selectFolderWorkspaces)
  const projectGroups = useAppStore((state) => state.projectGroups)
  return useMemo(
    () =>
      selectArchivedWorkspaceItems({
        repos,
        worktreesByRepo,
        folderWorkspaces,
        projectGroups
      }).filter((item) => item.hostId === hostId),
    [repos, worktreesByRepo, folderWorkspaces, projectGroups, hostId]
  )
}

export function ArchivedWorkspaceRow({
  item,
  pending
}: {
  item: ArchivedWorkspaceItem
  pending: PendingWork
}): React.JSX.Element {
  const t = useTranslate()
  const { key, name, workspaceId, hostId, repoId, isDefaultBranch } = item
  return (
    <CleanupRow
      name={name}
      kind={
        item.containerLabel
          ? t('cleanupPage.workspaceOf', 'Workspace · {{project}}', {
              project: item.containerLabel
            })
          : t('cleanupPage.workspace', 'Workspace')
      }
      reason={t('cleanupPage.notDeleted', 'Not deleted by itself')}
      actions={
        <>
          <CleanupAction
            label={t('cleanupPage.restore', 'Restore')}
            name={name}
            disabled={pending.isPending(key)}
            onClick={() =>
              pending.run(key, () =>
                setWorkspacesArchived(
                  [{ id: workspaceId, hostId, name, repoId, isDefaultBranch }],
                  false
                )
              )
            }
          />
          {/* A folder workspace is deleted from its project, where its folder is shown. */}
          {repoId ? (
            <CleanupAction
              label={t('cleanupPage.delete', 'Delete')}
              name={name}
              tone="delete"
              onClick={() => runWorktreeDelete(workspaceId, { expectedHostId: hostId })}
            />
          ) : null}
        </>
      }
    />
  )
}
