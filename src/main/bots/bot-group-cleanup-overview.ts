// What the cleanup page and the archive and delete questions say about each group: its code, its open
// to-dos, and whether it waits for its owner.
import { BOT_ITEM_OPEN_STATUSES } from '../../shared/bots/bot-items'
import { botGroupSessionIds, type BotGroup } from '../../shared/bots/bot-group'
import { mapWithConcurrency } from '../../shared/concurrency/map-with-concurrency'
import type { CleanupGroup, CleanupSeen } from '../../shared/squad/cleanup-overview'
import { hasUnansweredBotGroupQuestions } from './bot-group-cleanup-state'
import { readGroupCode } from './bot-group-copy'
import type { BotGroupRuntime } from './bot-group-runtime'

/** Each reads a worktree's status. */
const READS_AT_ONCE = 3

export function readCleanupGroups(
  groups: BotGroupRuntime,
  groupIds?: readonly string[]
): Promise<CleanupGroup[]> {
  return mapWithConcurrency(
    groups.store.list().filter((group) => !groupIds || groupIds.includes(group.id)),
    READS_AT_ONCE,
    async (group) => {
      const [{ code, head }, openTodos, waitsForOwner] = await Promise.all([
        readGroupCode(groups, group.id),
        countOpenTodos(groups, group),
        hasUnansweredBotGroupQuestions(groups, group)
      ])
      return { groupId: group.id, code, head, openTodos, waitsForOwner }
    }
  )
}

async function countOpenTodos(groups: BotGroupRuntime, group: BotGroup): Promise<number> {
  const store = await groups.runtime.botItems.existingStore(false)
  if (!store) {
    return 0
  }
  const chatIds = [...new Set(botGroupSessionIds([group, ...(group.threads ?? [])]))]
  const pages = await Promise.all(
    group.members.map(({ botId }) =>
      store.list({ botId, chatIds, statuses: BOT_ITEM_OPEN_STATUSES, limit: 1 })
    )
  )
  return pages.reduce(
    (total, { counts }) =>
      BOT_ITEM_OPEN_STATUSES.reduce((sum, status) => sum + (counts[status] ?? 0), total),
    0
  )
}

/** What its owner was shown of a group's code, in the form its delete is checked against. */
export function seenOfGroup({
  code,
  head
}: Pick<CleanupGroup, 'code' | 'head'>): CleanupSeen | null {
  if (!head || code.state === 'none') {
    return null
  }
  return {
    head,
    checkout:
      code.state === 'unknown'
        ? { state: 'unknown' }
        : {
            state: 'read',
            uncommitted: code.state === 'unsaved' ? code.uncommitted : 0,
            localFiles: code.state === 'unsaved' ? code.localFiles : 0
          }
  }
}
