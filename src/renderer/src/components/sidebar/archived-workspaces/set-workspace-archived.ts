import { toast } from 'sonner'
import { useAppStore } from '@/store'
import { translate } from '@/i18n/i18n'
import {
  LOCAL_EXECUTION_HOST_ID,
  type ExecutionHostId
} from '../../../../../shared/execution-host/execution-host'
import type { Repo } from '../../../../../shared/repository/repo-types'
import type { Worktree } from '../../../../../shared/worktree/types'
import { isDefaultBranchWorkspace } from '../../../../../shared/worktree/visibility/workspace-kinds'
import { resolveWorktreeDisplayName } from '@/lib/workspace/display/worktree-default-display-name'
import { revealRepoInProjectFilter } from '@/components/sidebar/worktree-list/controls/project-filter-reveal'

export type ArchiveWorkspaceTarget = {
  id: string
  hostId?: ExecutionHostId
  name: string
  repoId?: string | null
  isDefaultBranch?: boolean
}

export function archiveWorkspaceTargetFromWorktree(
  worktree: Worktree,
  repo?: Repo | null
): ArchiveWorkspaceTarget {
  return {
    id: worktree.id,
    hostId: worktree.hostId ?? LOCAL_EXECUTION_HOST_ID,
    name: resolveWorktreeDisplayName(worktree),
    repoId: worktree.repoId,
    isDefaultBranch: isDefaultBranchWorkspace(worktree, repo ?? undefined)
  }
}

function dedupeTargets(targets: readonly ArchiveWorkspaceTarget[]): ArchiveWorkspaceTarget[] {
  const seen = new Set<string>()
  const unique: ArchiveWorkspaceTarget[] = []
  for (const target of targets) {
    const key = `${target.hostId ?? LOCAL_EXECUTION_HOST_ID}\0${target.id}`
    if (seen.has(key)) {
      continue
    }
    seen.add(key)
    unique.push(target)
  }
  return unique
}

/** Archives or restores the given workspaces; archiving clears active selection and offers Undo. */
export async function setWorkspacesArchived(
  targets: readonly ArchiveWorkspaceTarget[],
  archived: boolean
): Promise<boolean> {
  const unique = dedupeTargets(targets)
  if (unique.length === 0) {
    return true
  }
  const { updateWorktreeMeta } = useAppStore.getState()
  const results = await Promise.all(
    unique.map((target) =>
      updateWorktreeMeta(
        target.id,
        { isArchived: archived },
        { executionHostId: target.hostId ?? LOCAL_EXECUTION_HOST_ID }
      )
    )
  )
  const written = unique.filter((_, index) => results[index]?.ok === true)
  const state = useAppStore.getState()

  if (written.length > 0 && archived) {
    const activeId = state.activeWorktreeId
    const activeHostId = state.activeWorkspaceExecutionHostId
    if (
      activeId !== null &&
      written.some(
        (target) =>
          target.id === activeId &&
          (activeHostId === null || (target.hostId ?? LOCAL_EXECUTION_HOST_ID) === activeHostId)
      )
    ) {
      state.setActiveWorktree(null)
    }
    const title =
      written.length === 1
        ? translate('sidebar.archivedWorkspaces.archived', '{{name}} archived', {
            name: written[0].name
          })
        : translate('sidebar.archivedWorkspaces.archivedMany', '{{count}} workspaces archived', {
            count: written.length
          })
    const description =
      written.length === 1
        ? translate(
            'sidebar.archivedWorkspaces.archivedDescription',
            'Restore it from Archived below the list.'
          )
        : translate(
            'sidebar.archivedWorkspaces.archivedManyDescription',
            'Restore them from Archived below the list.'
          )
    toast.success(title, {
      description,
      action: {
        label: translate('sidebar.archivedWorkspaces.undo', 'Undo'),
        onClick: () => void setWorkspacesArchived(written, false)
      }
    })
  } else if (written.length > 0 && !archived) {
    if (state.hideDefaultBranchWorkspace && written.some((target) => target.isDefaultBranch)) {
      state.setHideDefaultBranchWorkspace(false)
    }
    for (const target of written) {
      if (target.repoId) {
        revealRepoInProjectFilter(useAppStore.getState(), target.repoId)
      }
    }
  }

  if (written.length < unique.length) {
    toast.error(
      archived
        ? unique.length === 1
          ? translate('sidebar.archivedWorkspaces.archiveFailed', "Couldn't archive {{name}}.", {
              name: unique[0].name
            })
          : translate(
              'sidebar.archivedWorkspaces.archiveManyFailed',
              "Couldn't archive some workspaces."
            )
        : translate('sidebar.archivedWorkspaces.restoreFailed', "Couldn't restore {{name}}.", {
            name: unique[0].name
          })
    )
  }

  return written.length === unique.length
}
