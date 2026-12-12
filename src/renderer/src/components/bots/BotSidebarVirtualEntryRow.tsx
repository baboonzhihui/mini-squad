import type { Bot } from '../../../../shared/bot-types'
import type { BotGroup } from '../../../../shared/bots/bot-group'
import { botGroupMemberBots } from '../../../../shared/bots/bot-sidebar-entries'
import type { getHostKeyedBotSidebarEntries } from './bot-sidebar-entry-keys'
import { folderWorkspaceKey } from '../../../../shared/workspace/identity/workspace-scope'
import { BotGroupRow } from './BotGroupRow'
import { BotSidebarDragFrame, BotSidebarEntry, type BotSidebarEntryDrag } from './BotSidebarEntry'

export function BotSidebarVirtualEntryRow({
  entry,
  entryDrag,
  bots,
  activeGroupId,
  activeWorkspaceId,
  pendingRenameKey,
  draggable,
  onOpenBot,
  onManageMembers,
  onDeleteGroup,
  onClearRename
}: {
  entry: ReturnType<typeof getHostKeyedBotSidebarEntries>[number]
  entryDrag: BotSidebarEntryDrag | undefined
  bots: readonly Bot[]
  activeGroupId: string | null | undefined
  activeWorkspaceId: string | null
  pendingRenameKey: string | null
  draggable: boolean
  onOpenBot: () => void
  onManageMembers: (group: BotGroup) => void
  onDeleteGroup: (group: BotGroup) => void
  onClearRename: (entryId: string) => void
}): React.JSX.Element {
  return entry.kind === 'group' ? (
    <BotSidebarDragFrame id={entry.id} drag={entryDrag}>
      <BotGroupRow
        group={entry.group}
        home={entry.home}
        members={botGroupMemberBots(entry.group, bots)}
        isActive={activeGroupId === entry.group.id}
        onOpen={onOpenBot}
        onManageMembers={() => onManageMembers(entry.group)}
        onDelete={() => onDeleteGroup(entry.group)}
        dragHandle={draggable}
      />
    </BotSidebarDragFrame>
  ) : (
    <BotSidebarEntry
      bot={entry.bot}
      home={entry.home}
      isActive={activeWorkspaceId === folderWorkspaceKey(entry.home.id)}
      onOpen={onOpenBot}
      drag={entryDrag}
      beginRename={pendingRenameKey === entry.id}
      onBeginRenameConsumed={() => onClearRename(entry.id)}
    />
  )
}
