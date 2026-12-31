import type { Bot } from '../../../../../../shared/bot-types'
import type { BotGroup } from '../../../../../../shared/bots/bot-group'
import { isBotGroupArchived } from '@/lib/bot-group-cleanup'
import {
  botGroupBoundProjectId,
  currentProjectId
} from '../../../../../../shared/bots/bot-group-project'
import type { FolderWorkspace } from '../../../../../../shared/folder-workspaces/folder-workspace-types'
import type { HostSectionRow } from '../../../../../../shared/sidebar-list/hosts/host-section-rows'
import type { ProjectBotGroupRow } from '../../../../../../shared/sidebar-list/row-types'
import type { RenderRow } from './render-row'

export type { ProjectBotGroupRow }

const EMPTY_COLLAPSED_GROUPS: ReadonlySet<string> = new Set()

export function projectBotGroupRowKey(group: Pick<BotGroup, 'hostId' | 'id'>): string {
  return `bot-group:${group.hostId}:${group.id}`
}

/**
 * Inserts each project-bound group right below its bound project header row, ahead of the native
 * worktree rows. `projectIdOfRepoId` maps a header's anchor repo to the `Project.id` it belongs to.
 */
export function insertProjectBotGroupRows(
  rows: readonly HostSectionRow[],
  groups: readonly BotGroup[],
  bots: readonly Bot[],
  homes: readonly FolderWorkspace[],
  projectIdOfRepoId: ReadonlyMap<string, string>,
  collapsedGroups: ReadonlySet<string> = EMPTY_COLLAPSED_GROUPS
): RenderRow[] {
  if (groups.length === 0) {
    return [...rows]
  }
  const homeById = new Map(homes.map((home) => [home.id, home]))
  const rowsByProjectId = new Map<string, ProjectBotGroupRow[]>()
  for (const group of groups) {
    if (isBotGroupArchived(group)) {
      continue
    }
    const bound = botGroupBoundProjectId(group, bots)
    const projectId = bound && (currentProjectId(bound, projectIdOfRepoId) ?? bound)
    const home = homeById.get(group.folderWorkspaceId)
    if (!projectId || !home) {
      continue
    }
    const memberIds = new Set(group.members.map((member) => member.botId))
    const row: ProjectBotGroupRow = {
      type: 'project-bot-group',
      key: projectBotGroupRowKey(group),
      group,
      home,
      members: bots.filter((bot) => bot.hostId === group.hostId && memberIds.has(bot.id))
    }
    const list = rowsByProjectId.get(projectId) ?? []
    list.push(row)
    rowsByProjectId.set(projectId, list)
  }
  if (rowsByProjectId.size === 0) {
    return [...rows]
  }
  const result: RenderRow[] = []
  for (const row of rows) {
    result.push(row)
    if (row.type !== 'header' || !row.repo) {
      continue
    }
    const projectId = projectIdOfRepoId.get(row.repo.id) ?? row.repo.id
    const matched = rowsByProjectId.get(projectId)
    if (matched) {
      if (!collapsedGroups.has(row.collapseKey ?? row.key)) {
        const groupDepth = row.projectGroupDepth ?? 0
        result.push(
          ...(groupDepth > 0 ? matched.map((entry) => ({ ...entry, groupDepth })) : matched)
        )
      }
      rowsByProjectId.delete(projectId)
    }
  }
  return result
}
