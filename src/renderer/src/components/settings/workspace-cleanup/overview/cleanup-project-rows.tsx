import type React from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { normalizeRuntimePathForComparison } from '../../../../../../shared/file-access/cross-platform-path'
import type { ExecutionHostId } from '../../../../../../shared/execution-host/execution-host'
import type { RuntimeClientTarget } from '../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type { CleanupCopy } from '../../../../../../shared/squad/cleanup-overview'
import type { Worktree } from '../../../../../../shared/worktree/types'
import { LeftCopyRow, LooseBranchRow, ToolWorktreeRow } from './cleanup-leftover-rows'
import type { CleanupProjectOnHost } from './use-cleanup-overview'
import { useLeftoverRemoval, type LeftoverRemoval } from './use-leftover-removal'
import type { PendingWork } from './use-pending-work'

export type OnProject = {
  owner: RuntimeClientTarget
  hostId: ExecutionHostId
  pending: PendingWork
  refreshProject: (repoId: string) => Promise<void>
}

/** Gives a row its project's removal calls. */
function WithRemoval({
  entry: { project },
  owner,
  children
}: {
  entry: CleanupProjectOnHost
  owner: RuntimeClientTarget
  children: (removal: LeftoverRemoval) => React.ReactNode
}): React.ReactNode {
  return children(useLeftoverRemoval(owner, project))
}

const shared = (
  { repo }: CleanupProjectOnHost,
  { hostId, pending, refreshProject }: OnProject
) => ({
  repo,
  hostId,
  pending,
  onChanged: () => refreshProject(repo.id)
})

export function projectCopyRows(
  entry: CleanupProjectOnHost,
  on: OnProject,
  isLeft: (copy: CleanupCopy) => boolean
): React.ReactNode[] {
  return entry.project.copies.filter(isLeft).map((copy) => (
    <WithRemoval key={`${entry.repo.id}:${copy.path}`} entry={entry} owner={on.owner}>
      {(removal) => <LeftCopyRow {...shared(entry, on)} copy={copy} removal={removal} />}
    </WithRemoval>
  ))
}

export function projectWorktreeRows(
  entry: CleanupProjectOnHost,
  on: OnProject,
  worktreesByRepo: Readonly<Record<string, readonly Worktree[] | undefined>>
): React.ReactNode[] {
  const { repo, project } = entry
  const inSidebar = worktreesByRepo[repo.id]
  return project.worktrees.flatMap((worktree) => {
    const path = normalizeRuntimePathForComparison(worktree.path)
    const workspace =
      inSidebar?.find((row) => normalizeRuntimePathForComparison(row.path) === path) ?? null
    // Deleted from the sidebar since it was read.
    if (worktree.listed && inSidebar && !workspace) {
      return []
    }
    return [
      <WithRemoval key={`${repo.id}:${worktree.path}`} entry={entry} owner={on.owner}>
        {(removal) => (
          <ToolWorktreeRow
            {...shared(entry, on)}
            worktree={worktree}
            target={project.target}
            workspace={worktree.listed ? workspace : null}
            removal={removal}
          />
        )}
      </WithRemoval>
    ]
  })
}

export function projectBranchRows(entry: CleanupProjectOnHost, on: OnProject): React.ReactNode[] {
  const { repo, project } = entry
  const rows: React.ReactNode[] = project.branches.map((branch) => (
    <WithRemoval key={`${repo.id}:${branch.name}`} entry={entry} owner={on.owner}>
      {(removal) => (
        <LooseBranchRow
          {...shared(entry, on)}
          branch={branch}
          target={project.target}
          removal={removal}
        />
      )}
    </WithRemoval>
  ))
  return project.moreBranches > 0
    ? [...rows, <MoreBranches key={`${repo.id}:more`} entry={entry} />]
    : rows
}

function MoreBranches({
  entry: { repo, project }
}: {
  entry: CleanupProjectOnHost
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <p data-settings-row="" className="py-2.5 text-xs text-muted-foreground">
      {t(
        'cleanupPage.moreBranches',
        '{{count}} newer branches of {{project}} are listed once these are gone.',
        {
          count: project.moreBranches,
          project: repo.displayName,
          defaultValue_one: '{{count}} newer branch of {{project}} is listed once these are gone.'
        }
      )}
    </p>
  )
}
