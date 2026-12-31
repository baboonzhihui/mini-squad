import {
  botGroupArchiveDaysRemaining,
  botGroupDeleteDaysRemaining,
  getDefaultBotGroupCleanupPolicy,
  type BotGroupCleanupPolicy
} from '../../../shared/bots/bot-group-cleanup-policy'
import type { BotGroup } from '../../../shared/bots/bot-group'
import type { WorktreeStatus } from '../../../shared/worktree/row-display/worktree-status-rollup'

export const DEFAULT_BOT_GROUP_CLEANUP_POLICY: BotGroupCleanupPolicy =
  getDefaultBotGroupCleanupPolicy()

export type DeletedBotGroupRecord = {
  id: string
  name: string
  deletedAt: number
  conclusion: string | null
}

/** True when the group has a valid positive archive timestamp. */
export function isBotGroupArchived(
  group: Pick<BotGroup, 'archivedAt'> | null | undefined
): boolean {
  return (
    typeof group?.archivedAt === 'number' &&
    Number.isFinite(group.archivedAt) &&
    group.archivedAt > 0
  )
}

/** Remaining whole days until auto-archive, or null when kept, blocked, archived, disabled, or unknown. */
export function getBotGroupArchiveDaysRemaining(
  group: BotGroup,
  policy: BotGroupCleanupPolicy,
  now: number,
  status: WorktreeStatus | null
): number | null {
  return botGroupArchiveDaysRemaining({
    now,
    policy,
    archivedAt: group.archivedAt,
    keepFromCleanup: group.keepFromCleanup,
    lastActivityAt: group.lastActivityAt,
    archiveTimerResetAt: group.archiveTimerResetAt,
    hasActiveMembers: status === 'working',
    hasUnansweredQuestions: status === 'permission'
  })
}

/** Remaining whole days until auto-delete for an archived group, or null when kept, disabled, or unknown. */
export function getBotGroupDeleteDaysRemaining(
  group: BotGroup,
  policy: BotGroupCleanupPolicy,
  now: number
): number | null {
  return botGroupDeleteDaysRemaining({
    now,
    policy,
    archivedAt: group.archivedAt,
    keepFromCleanup: group.keepFromCleanup,
    lastActivityAt: group.lastActivityAt,
    archiveTimerResetAt: group.archiveTimerResetAt,
    hasActiveMembers: false,
    hasUnansweredQuestions: false
  })
}
