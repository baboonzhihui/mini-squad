import type { BotGroup } from '../../../../../shared/bots/bot-group'
import { isBotGroupArchived } from '@/lib/bot-group-cleanup'
import {
  LOCAL_EXECUTION_HOST_ID,
  type ExecutionHostId
} from '../../../../../shared/execution-host/execution-host'
import { getFolderWorkspaceHostId } from '../../../../../shared/folder-workspaces/folder-workspace-host-id'
import type { FolderWorkspace } from '../../../../../shared/folder-workspaces/folder-workspace-types'
import { isRepoHiddenFromProjects } from '../../../../../shared/project/catalog/hidden-projects'
import type { ProjectGroup } from '../../../../../shared/project/groups/project-group-types'
import type { Repo } from '../../../../../shared/repository/repo-types'
import { folderWorkspaceKey } from '../../../../../shared/workspace/identity/workspace-scope'
import { getWorktreeHostIdentity } from '../../../../../shared/worktree/host-qualified-identity'
import { isWorktreeRetiredByRemoval } from '../../../../../shared/worktree/removal/removal-visibility'
import type { Worktree } from '../../../../../shared/worktree/types'
import { isDefaultBranchWorkspace } from '../../../../../shared/worktree/visibility/workspace-kinds'
import { resolveWorktreeDisplayName } from '@/lib/workspace/display/worktree-default-display-name'
import { repoMatchesHostIdentity } from '@/store/repos/repo-host-identity'
import {
  selectFolderWorkspaces,
  selectWorktreesByRepo
} from '@/store/workspaces/catalog/workspace-record-fields'

export type ArchivedWorkspaceItem = {
  key: string
  workspaceId: string
  hostId: ExecutionHostId
  name: string
  containerLabel: string | null
  repo: Repo | null
  repoId: string | null
  isDefaultBranch: boolean
  lastActivityAt: number
}

export type ArchivedBotGroupItem = {
  kind: 'group'
  key: string
  hostId: ExecutionHostId
  group: BotGroup
  name: string
  archivedAt: number
  lastActivityAt: number
}

export type ArchivedSidebarItem =
  | ({ kind: 'workspace' } & ArchivedWorkspaceItem)
  | ArchivedBotGroupItem

type ArchivedWorkspaceInput = {
  repos: readonly Repo[]
  worktreesByRepo: Readonly<Record<string, readonly Worktree[] | undefined>>
  folderWorkspaces: readonly FolderWorkspace[]
  projectGroups: readonly ProjectGroup[]
  botGroups?: readonly BotGroup[]
}

function findWorktreeRepo(
  repos: readonly Repo[],
  repoId: string,
  hostId: ExecutionHostId
): Repo | undefined {
  return (
    repos.find((repo) => repoMatchesHostIdentity(repo, repoId, hostId)) ??
    repos.find((repo) => repo.id === repoId)
  )
}

function isEligibleArchivedWorktree(
  worktree: Worktree,
  repos: readonly Repo[]
): { repo: Repo; hostId: ExecutionHostId } | null {
  if (!worktree.isArchived || isWorktreeRetiredByRemoval(worktree) || worktree.botOwner) {
    return null
  }
  const hostId = worktree.hostId ?? LOCAL_EXECUTION_HOST_ID
  const repo = findWorktreeRepo(repos, worktree.repoId, hostId)
  if (!repo || isRepoHiddenFromProjects(repo)) {
    return null
  }
  return { repo, hostId }
}

function findEligibleFolderGroup(
  folder: FolderWorkspace,
  projectGroupsById: ReadonlyMap<string, ProjectGroup>
): ProjectGroup | null {
  if (!folder.isArchived || folder.botOwner) {
    return null
  }
  return projectGroupsById.get(folder.projectGroupId) ?? null
}

/** Fast check for whether the sidebar should load the Archived directory surface. */
export function hasAnyArchivedWorkspace(input: ArchivedWorkspaceInput): boolean {
  if (input.botGroups?.some((group) => isBotGroupArchived(group))) {
    return true
  }
  for (const worktrees of Object.values(selectWorktreesByRepo(input))) {
    if (!worktrees) {
      continue
    }
    for (const worktree of worktrees) {
      if (isEligibleArchivedWorktree(worktree, input.repos)) {
        return true
      }
    }
  }
  if (selectFolderWorkspaces(input).length === 0 || input.projectGroups.length === 0) {
    return false
  }
  const projectGroupsById = new Map(input.projectGroups.map((group) => [group.id, group]))
  for (const folder of selectFolderWorkspaces(input)) {
    if (findEligibleFolderGroup(folder, projectGroupsById)) {
      return true
    }
  }
  return false
}

/** Builds the sorted list of archived Git worktrees and folder workspaces shown under the sidebar. */
export function selectArchivedWorkspaceItems(
  input: ArchivedWorkspaceInput
): ArchivedWorkspaceItem[] {
  const items: ArchivedWorkspaceItem[] = []
  for (const worktrees of Object.values(selectWorktreesByRepo(input))) {
    if (!worktrees) {
      continue
    }
    for (const worktree of worktrees) {
      const eligible = isEligibleArchivedWorktree(worktree, input.repos)
      if (!eligible) {
        continue
      }
      items.push({
        key: getWorktreeHostIdentity(worktree),
        workspaceId: worktree.id,
        hostId: eligible.hostId,
        name: resolveWorktreeDisplayName(worktree),
        containerLabel: eligible.repo.displayName,
        repo: eligible.repo,
        repoId: worktree.repoId,
        isDefaultBranch: isDefaultBranchWorkspace(worktree, eligible.repo),
        lastActivityAt: worktree.lastActivityAt
      })
    }
  }
  if (selectFolderWorkspaces(input).length > 0 && input.projectGroups.length > 0) {
    const projectGroupsById = new Map(input.projectGroups.map((group) => [group.id, group]))
    for (const folder of selectFolderWorkspaces(input)) {
      const projectGroup = findEligibleFolderGroup(folder, projectGroupsById)
      if (!projectGroup) {
        continue
      }
      const hostId = getFolderWorkspaceHostId(folder, input.projectGroups)
      items.push({
        key: `folder:${hostId}:${folder.id}`,
        workspaceId: folderWorkspaceKey(folder.id),
        hostId,
        name: folder.name,
        containerLabel: projectGroup.name,
        repo: null,
        repoId: null,
        isDefaultBranch: false,
        lastActivityAt: folder.lastActivityAt
      })
    }
  }
  return items.sort((a, b) => b.lastActivityAt - a.lastActivityAt || a.name.localeCompare(b.name))
}

/** Builds the combined sorted list of archived workspaces and archived bot groups. */
export function selectArchivedSidebarItems(input: ArchivedWorkspaceInput): ArchivedSidebarItem[] {
  const workspaces: ArchivedSidebarItem[] = selectArchivedWorkspaceItems(input).map((item) => ({
    kind: 'workspace',
    ...item
  }))
  const groups: ArchivedSidebarItem[] = (input.botGroups ?? [])
    .filter((group) => isBotGroupArchived(group))
    .map((group) => ({
      kind: 'group',
      key: `bot-group:${group.hostId}:${group.id}`,
      hostId: group.hostId,
      group,
      name: group.name,
      archivedAt: group.archivedAt ?? 0,
      lastActivityAt: Math.max(group.archivedAt ?? 0, group.lastActivityAt ?? 0)
    }))
  return [...workspaces, ...groups].sort(
    (a, b) => b.lastActivityAt - a.lastActivityAt || a.name.localeCompare(b.name)
  )
}
