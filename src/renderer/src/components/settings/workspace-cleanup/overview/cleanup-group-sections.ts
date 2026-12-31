import { isBotGroupArchived } from '@/lib/bot-group-cleanup'
import type { BotGroup } from '../../../../../../shared/bots/bot-group'
import {
  evaluateBotGroupCleanup,
  type BotGroupCleanupPolicy
} from '../../../../../../shared/bots/bot-group-cleanup-policy'
import type { CleanupCopy, CleanupGroup } from '../../../../../../shared/squad/cleanup-overview'

export type GroupSections = {
  needsYou: BotGroup[]
  inProgress: BotGroup[]
  archived: BotGroup[]
}

/** A copy a bot made for one job is most likely still in use within a day. */
const COPY_REST_MS = 24 * 60 * 60 * 1000

export const isLeftCopy = (copy: CleanupCopy, now: number): boolean =>
  now - copy.createdAt > COPY_REST_MS

/** What keeps a group from being cleaned up by itself is its owner's to settle; each is shown once. */
export function sortGroupsForCleanup(
  groups: readonly BotGroup[],
  codeByGroup: ReadonlyMap<string, CleanupGroup>,
  policy: BotGroupCleanupPolicy | null,
  now: number
): GroupSections {
  const sections: GroupSections = { needsYou: [], inProgress: [], archived: [] }
  for (const group of groups) {
    const cleanup = codeByGroup.get(group.id)
    const waits = cleanup?.waitsForOwner === true
    if (isBotGroupArchived(group)) {
      const codeHeld = cleanup?.code.state === 'unsaved' || cleanup?.code.state === 'unknown'
      sections[codeHeld || waits ? 'needsYou' : 'archived'].push(group)
    } else {
      const overdue =
        waits &&
        policy !== null &&
        evaluateBotGroupCleanup({
          ...group,
          now,
          policy,
          hasActiveMembers: false,
          hasUnansweredQuestions: false
        }).action === 'archive'
      sections[overdue ? 'needsYou' : 'inProgress'].push(group)
    }
  }
  const idleSince = (group: BotGroup): number =>
    Math.max(group.lastActivityAt ?? 0, group.archivedAt ?? 0)
  for (const list of Object.values(sections)) {
    list.sort((a, b) => idleSince(a) - idleSince(b) || a.name.localeCompare(b.name))
  }
  return sections
}
