import type { Bot } from '../bot-types'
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
