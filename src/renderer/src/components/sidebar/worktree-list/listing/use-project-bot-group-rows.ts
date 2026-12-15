import { useMemo } from 'react'
import { useAppStore } from '@/store'
import { useBots, useBotHomeWorkspaces } from '@/lib/bot-catalog'
import { useBotGroups } from '@/lib/bot-group-list'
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

/** The sidebar's section rows with project-bound bot groups inserted under their project headers. */
export function useProjectBotGroupRows(rows: readonly HostSectionRow[]): RenderRow[] {
  const bots = useBots()
  const groups = useBotGroups()
  const homes = useBotHomeWorkspaces(bots, groups)
  const projectIdByRepoId = useProjectIdByRepoId()
  return useMemo(
    () => insertProjectBotGroupRows(rows, groups, bots, homes, projectIdByRepoId),
    [rows, groups, bots, homes, projectIdByRepoId]
  )
}
