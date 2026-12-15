import type { BotGroup } from '../../shared/bots/bot-group'

/** Stored group JSON: an unbind writes the empty-string marker so the rollback trigger keeps it cleared. */
export function botGroupRecordJson(group: BotGroup): string {
  return JSON.stringify({
    ...group,
    remoteMembers: group.remoteMembers ?? [],
    projectId: group.projectId ?? ''
  })
}
