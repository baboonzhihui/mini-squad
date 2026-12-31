import { useMemo } from 'react'
import { useAppStore } from '@/store'
import { useBots, useBotHomeWorkspaces } from '@/lib/bot-catalog'
import { useBotGroups } from '@/lib/bot-group-list'
import { isBotGroupArchived } from '@/lib/bot-group-cleanup'
import {
  botGroupBoundProjectId,
  currentProjectId
} from '../../../../../../shared/bots/bot-group-project'
import type { Repo } from '../../../../../../shared/repository/repo-types'
import type { HostSectionRow } from '../../../../../../shared/sidebar-list/hosts/host-section-rows'
import type { RenderRow } from './render-row'
import { insertProjectBotGroupRows } from './project-bot-group-rows'

/** Maps a sidebar header's anchor repo to the `Project.id` it belongs to. */
export function useProjectIdByRepoId(): ReadonlyMap<string, string> {
  const projects = useAppStore((s) => s.projects)
  const setups = useAppStore((s) => s.projectHostSetups)
  return useMemo(() => {
    const map = new Map<string, string>()
    for (const setup of setups) {
      map.set(setup.repoId, setup.projectId)
    }
    for (const project of projects) {
      for (const repoId of project.sourceRepoIds) {
        map.set(repoId, project.id)
      }
      for (const member of project.members ?? []) {
        if (member.repoId) {
          map.set(member.repoId, project.id)
        }
      }
    }
    return map
  }, [projects, setups])
}

/** Repo IDs with at least one renderable project-bound bot group. */
export function useProjectBotGroupRepoIds(repos: readonly Repo[]): ReadonlySet<string> {
  const bots = useBots()
  const groups = useBotGroups()
  const homes = useBotHomeWorkspaces(bots, groups)
  const projectIdByRepoId = useProjectIdByRepoId()
  return useMemo(() => {
    const repoIds = new Set<string>()
    if (groups.length === 0 || repos.length === 0) {
      return repoIds
    }
    const homeIds = new Set(homes.map((home) => home.id))
    const boundProjectIds = new Set<string>()
    for (const group of groups) {
      if (isBotGroupArchived(group)) {
        continue
      }
      const projectId = botGroupBoundProjectId(group, bots)
      if (projectId && homeIds.has(group.folderWorkspaceId)) {
        boundProjectIds.add(currentProjectId(projectId, projectIdByRepoId) ?? projectId)
      }
    }
    if (boundProjectIds.size === 0) {
      return repoIds
    }
    for (const repo of repos) {
      const projectId = projectIdByRepoId.get(repo.id) ?? repo.id
      if (boundProjectIds.has(projectId)) {
        repoIds.add(repo.id)
      }
    }
    return repoIds
  }, [bots, groups, homes, projectIdByRepoId, repos])
}

/** The sidebar's section rows with project-bound bot groups inserted under their project headers. */
export function useProjectBotGroupRows(
  rows: readonly HostSectionRow[],
  collapsedGroups?: ReadonlySet<string>
): RenderRow[] {
  const bots = useBots()
  const groups = useBotGroups()
  const homes = useBotHomeWorkspaces(bots, groups)
  const projectIdByRepoId = useProjectIdByRepoId()
  return useMemo(
    () => insertProjectBotGroupRows(rows, groups, bots, homes, projectIdByRepoId, collapsedGroups),
    [rows, groups, bots, homes, projectIdByRepoId, collapsedGroups]
  )
}
