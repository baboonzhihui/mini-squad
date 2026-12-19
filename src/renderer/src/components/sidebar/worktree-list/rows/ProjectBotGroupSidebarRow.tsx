import React, { useState } from 'react'
import type { VirtualItem } from '@tanstack/react-virtual'
import { cn } from '@/lib/class-names'
import { useAppStore } from '@/store'
import { selectFrontTab } from '@/store/slices/tabs/active-tab-selection'
import { findBotGroupRoom } from '../../../../../../shared/bots/bot-group'
import type { ProjectBotGroupRow } from '../listing/project-bot-group-rows'
import { BotGroupRow } from '@/components/bots/BotGroupRow'
import { LazyBotGroupMembersDialog } from '@/components/bots/lazy-bot-dialogs'
import { useBotGroupDelete } from '@/components/bots/use-bot-group-delete'
import { getWorktreeVirtualRowTransform } from '../viewport/virtual-rows'
import { getWorktreeCardSurfaceInsetDirect } from './indentation'

/** A project group's room as a virtual row under its bound project header in the sidebar. */
export function ProjectBotGroupSidebarRow({
  row,
  vItem,
  measureVirtualRowElement
}: {
  row: ProjectBotGroupRow
  vItem: VirtualItem
  measureVirtualRowElement: (element: HTMLDivElement | null) => void
}): React.JSX.Element {
  const [editing, setEditing] = useState(false)
  const deleteGroup = useBotGroupDelete()
  const activeRoomId = useAppStore((state) => {
    const tab = selectFrontTab(state)
    return tab?.contentType === 'room' ? tab.entityId : null
  })
  const isActive = activeRoomId !== null && findBotGroupRoom([row.group], activeRoomId) !== null
  const surfaceInset = getWorktreeCardSurfaceInsetDirect(true, row.groupDepth ?? 0)
  return (
    <div
      key={vItem.key}
      role="presentation"
      data-worktree-virtual-row
      data-worktree-virtual-row-key={String(vItem.key)}
      data-worktree-virtual-row-start={vItem.start}
      data-index={vItem.index}
      ref={measureVirtualRowElement}
      className={cn('absolute left-0 right-0 top-0')}
      style={{ transform: getWorktreeVirtualRowTransform(vItem.start, 0) }}
    >
      <div
        className="py-0.5"
        style={surfaceInset > 0 ? { paddingLeft: `${surfaceInset}px` } : undefined}
      >
        <BotGroupRow
          group={row.group}
          home={row.home}
          members={row.members}
          isActive={isActive}
          onOpen={() => undefined}
          onManageMembers={() => setEditing(true)}
          onDelete={() => void deleteGroup(row.group)}
        />
      </div>
      {editing ? (
        <LazyBotGroupMembersDialog group={row.group} onClose={() => setEditing(false)} />
      ) : null}
    </div>
  )
}
