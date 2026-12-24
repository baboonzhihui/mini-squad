import type { Bot } from '../bot-types'
import type { Project } from '../project/project-types'
import type { BotGroup } from './bot-group-schema'

/**
 * The Project a group room is bound to (`Project.id`). Old rooms saved before `projectId` fall back
 * to the single Project their member bots share, so they still land under the right project.
 */
export function botGroupBoundProjectId(
  group: Pick<BotGroup, 'projectId' | 'members'>,
  bots: readonly Pick<Bot, 'id' | 'projectId'>[]
): string | undefined {
  if (group.projectId) {
    return group.projectId
  }
  const ids = new Set<string>()
  for (const member of group.members) {
    const projectId = bots.find((bot) => bot.id === member.botId)?.projectId
    if (projectId) {
      ids.add(projectId)
    }
  }
  return ids.size === 1 ? [...ids][0] : undefined
}

/** Each repo's project, and each project under its own id. */
export function projectIdsByRepoId(
  projects: readonly Pick<Project, 'id' | 'sourceRepoIds'>[]
): Map<string, string> {
  return new Map(
    projects.flatMap(({ id, sourceRepoIds }) =>
      [id, ...sourceRepoIds].map((key): [string, string] => [key, id])
    )
  )
}

/**
 * The project a saved binding means today. A project's id follows its repo's identity, so linking a
 * remote renames it; undefined once the project was removed, even if its folder was added again.
 */
export function currentProjectId(
  bound: string,
  projectIdOfRepoId: ReadonlyMap<string, string>
): string | undefined {
  return (
    projectIdOfRepoId.get(bound.replace(/^repo:/, '')) ??
    [...projectIdOfRepoId.values()].find((id) => id === bound)
  )
}
