// The Bots list's folded parts, after its active rows: paused bots, then archived groups.
import type { WorkspaceListItem } from '../worktree/workspace-list/workspace-list-types'
import type { DrawnBotEntry } from './host-bot-entries'

/** Each bot or group after the first draws the divider above it. */
export function withBotDividers(
  entries: readonly DrawnBotEntry[]
): { entry: DrawnBotEntry; items: WorkspaceListItem[] }[] {
  return entries.map((entry, index) => ({
    entry,
    items: entry.items.map((item, at) =>
      index > 0 && at === 0
        ? { row: item.row, view: { ...item.view, botDivider: true as const } }
        : item
    )
  }))
}

/** The Paused section's header: how many, the first few faces, and what they need. */
export function pausedHeader(paused: readonly DrawnBotEntry[], open: boolean): WorkspaceListItem {
  const first = paused[0].items[0]
  return {
    // The row it borrows is never drawn; not active, so the list's scroll never targets it.
    row: { ...first.row, isActive: false },
    view: {
      sectionListKey: 'bots-paused',
      botsPaused: {
        count: paused.length,
        open,
        faces: paused.slice(0, 3).flatMap(({ items }) => {
          const facts = items[0]?.view.botFacts
          return facts ? [{ id: facts.botId, avatar: facts.avatar }] : []
        }),
        needs: paused.flatMap(({ preview }) => (preview ? [preview.needs] : []))
      }
    }
  }
}

export function archivedHeader(
  archived: readonly DrawnBotEntry[],
  open: boolean
): WorkspaceListItem {
  const first = archived[0].items[0]
  return {
    row: { ...first.row, isActive: false },
    view: { sectionListKey: 'bots-archived', botsArchived: { count: archived.length, open } }
  }
}
