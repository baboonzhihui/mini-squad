import type { BotGroup } from '../../shared/bots/bot-group'

/** Stored group JSON: cleared markers keep rollback triggers from restoring removed values. */
export function botGroupRecordJson(group: BotGroup): string {
  return JSON.stringify({
    ...group,
    remoteMembers: group.remoteMembers ?? [],
    projectId: group.projectId ?? '',
    archivedAt: group.archivedAt ?? null,
    keepFromCleanup: group.keepFromCleanup ?? false
  })
}
