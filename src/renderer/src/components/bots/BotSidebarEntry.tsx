import React, { useMemo } from 'react'
import { cn } from '@/lib/class-names'
import type { Bot } from '../../../../shared/bot-types'
import type { FolderWorkspace } from '../../../../shared/folder-workspaces/folder-workspace-types'
import { countLiveBotWorkspaces } from '../../../../shared/bots/bot-sidebar-workspaces'
import { ROOT_PROJECT_GROUP_HEADER_BUCKET } from '@/components/sidebar/worktree-list/drag/project-group-header-drop'
import { BotRow } from './BotRow'
import { botSidebarEntryKey } from './bot-sidebar-entry-keys'
import { useBotHostOffline } from '@/lib/bot-host-views'
import { useBotStatusWorkers } from '@/lib/bot-own-work'
import { useBotWorkerWorkspaces, useLiveWorkspaceStatuses } from './use-bot-worker-statuses'

/** The Bots section's reorder, which measures each entry by these attributes. */
export type BotSidebarEntryDrag = {
  index: number
  dragging: boolean
  /** Some bot is dragging, so rows slide to their drop offsets. */
  settling: boolean
  /** How far this row slides to open the drop gap. */
  offset: number
  onPointerDown: (event: React.PointerEvent<HTMLElement>) => void
}

export function BotSidebarEntry({
  bot,
  home,
  isActive,
  onOpen,
  drag,
  beginRename = false,
  onBeginRenameConsumed
}: {
  bot: Bot
  home: FolderWorkspace
  isActive: boolean
  onOpen: () => void
  drag?: BotSidebarEntryDrag
  beginRename?: boolean
  onBeginRenameConsumed?: () => void
}): React.JSX.Element {
  // A disconnected server's row keeps its place in a drag but can't start one: nothing can save it.
  const offline = useBotHostOffline(bot.hostId)
  const frameDrag = drag && offline ? { ...drag, onPointerDown: ignorePointerDown } : drag
  const { childWorktrees } = useBotWorkerWorkspaces(bot, home)
  // The viewer's own work alone.
  const statusWorkspaces = useBotStatusWorkers(bot, childWorktrees)
  const workspaceIds = useMemo(
    () => statusWorkspaces.map((worktree) => worktree.id),
    [statusWorkspaces]
  )
  const statuses = useLiveWorkspaceStatuses(workspaceIds)
  return (
    <BotSidebarDragFrame id={botSidebarEntryKey(bot)} drag={frameDrag}>
      <BotRow
        bot={bot}
        home={home}
        isActive={isActive}
        onOpen={onOpen}
        dragHandle={drag !== undefined && !offline}
        beginRename={beginRename}
        onBeginRenameConsumed={onBeginRenameConsumed}
        workerCounts={offline ? null : countLiveBotWorkspaces(statuses)}
      />
    </BotSidebarDragFrame>
  )
}

function ignorePointerDown(): void {}

/** One entry of the Bots section's reorder, a bot's or a group's; the drag measures this frame. */
export function BotSidebarDragFrame({
  id,
  drag,
  children
}: {
  id: string
  drag: BotSidebarEntryDrag | undefined
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <div
      className={cn(
        'flex flex-col',
        // The floating copy is the affordance, as for a dragged workspace row.
        drag?.dragging && 'pointer-events-none opacity-0'
      )}
      data-bot-sidebar-entry={id}
      data-project-group-header-id={drag ? id : undefined}
      data-project-group-header-index={drag?.index}
      data-project-group-header-bucket={drag ? ROOT_PROJECT_GROUP_HEADER_BUCKET : undefined}
      onPointerDown={drag?.onPointerDown}
    >
      {/* Only the content slides, so the drag keeps measuring the frame where it stands. */}
      <div
        className={cn(
          'flex flex-col',
          drag?.settling && 'transition-transform duration-150 ease-out will-change-transform'
        )}
        style={drag?.offset ? { transform: `translateY(${drag.offset}px)` } : undefined}
      >
        {children}
      </div>
    </div>
  )
}
