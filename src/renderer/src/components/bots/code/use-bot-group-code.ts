// The code a group works in, as this window's catalog knows it: its own copy, or the folder of its
// project, which its other groups share.
import { useMemo } from 'react'
import { useAppStore } from '@/store'
import {
  selectDetectedWorktreesByRepo,
  selectWorktreesByRepo
} from '@/store/workspaces/catalog/workspace-record-fields'
import { useBots } from '@/lib/bot-catalog'
import { useProjectIdByRepoId } from '@/components/sidebar/worktree-list/listing/use-project-bot-group-rows'
import { resolveReviewRepository } from '@/lib/source-control/review/review-owner'
import type { SourceControlScope } from '@/components/right-sidebar/source-control/panel/worktree-scope'
import type { BotGroup } from '../../../../../shared/bots/bot-group'
import { botGroupCopyInUse, type BotGroupCopy } from '../../../../../shared/bots/bot-group-code'
import {
  botGroupBoundProjectId,
  currentProjectId
} from '../../../../../shared/bots/bot-group-project'
import { isFolderRepo } from '../../../../../shared/repository/repo-kind'
import type { Worktree } from '../../../../../shared/worktree/types'
import { areRuntimePathsEqual } from '../../../../../shared/worktree/visibility/ownership'
import { folderWorkspaceKey } from '../../../../../shared/workspace/identity/workspace-scope'

export type BotGroupCodeView = {
  /** Its worktree and repository, with the group's page as the place opened files land on. */
  owner: SourceControlScope
  isGit: boolean
  /** The group's own copy; undefined while it works in the project's folder. */
  copy: BotGroupCopy | undefined
  /** The copy was just made and git's list of worktrees is not read again yet: `owner` is still the
   *  project's folder, which keeps the tabs in place but must not be shown as the group's code. */
  reading: boolean
}

/** The project's main worktree, else any of it. */
function projectWorktree(
  worktreesByRepo: Readonly<Record<string, readonly Worktree[]>>,
  projectId: string
): Worktree | null {
  const rows = Object.values(worktreesByRepo)
    .flat()
    .filter((worktree) => worktree.projectId === projectId || worktree.repoId === projectId)
  return rows.find((worktree) => worktree.isMainWorktree) ?? rows[0] ?? null
}

/** Null for a group with no project here, and until the project's worktrees are read. */
export function useBotGroupCode(group: BotGroup | null | undefined): BotGroupCodeView | null {
  const bots = useBots(Boolean(group))
  const worktreesByRepo = useAppStore(selectWorktreesByRepo)
  const copy = botGroupCopyInUse(group?.code)
  // The copy is in no list of workspaces, only among the worktrees git reports.
  const detected = useAppStore((state) =>
    copy ? selectDetectedWorktreesByRepo(state)[copy.repoId]?.worktrees : undefined
  )
  const repos = useAppStore((state) => state.repos)
  const projectIdOfRepoId = useProjectIdByRepoId()
  return useMemo(() => {
    const bound = group && botGroupBoundProjectId(group, bots)
    if (!group || !bound) {
      return null
    }
    const own = copy && detected?.find((row) => areRuntimePathsEqual(row.path, copy.path))
    const worktree =
      own ?? projectWorktree(worktreesByRepo, currentProjectId(bound, projectIdOfRepoId) ?? bound)
    const repo = worktree && resolveReviewRepository(repos, worktree)
    if (!worktree || !repo) {
      return null
    }
    return {
      owner: {
        worktreeId: worktree.id,
        repoId: worktree.repoId,
        executionHostId: worktree.hostId ?? group.hostId,
        // Compared with the branch it merges back into, not the project's default one.
        worktree: copy && own ? { ...worktree, baseRef: copy.target } : worktree,
        attachedAt: copy?.createdAt ?? 0,
        repo,
        placementWorkspaceId: folderWorkspaceKey(group.folderWorkspaceId)
      },
      isGit: !isFolderRepo(repo),
      copy,
      reading: Boolean(copy && !own)
    }
  }, [group, bots, copy, detected, worktreesByRepo, projectIdOfRepoId, repos])
}

/** Files the group changed: not committed yet, and in its own copy also those only committed there. */
export function useBotGroupChangeCount(code: BotGroupCodeView | null): number {
  const worktreeId = code && !code.reading ? code.owner.worktreeId : undefined
  const uncommitted = useAppStore((s) =>
    worktreeId ? s.gitStatusByWorktree[worktreeId] : undefined
  )
  const committed = useAppStore((s) =>
    worktreeId && code?.copy ? s.gitBranchChangesByWorktree[worktreeId] : undefined
  )
  return useMemo(
    () => new Set([...(uncommitted ?? []), ...(committed ?? [])].map(({ path }) => path)).size,
    [uncommitted, committed]
  )
}
