import type { getHostKeyedBotSidebarEntries } from './bot-sidebar-entry-keys'
import { folderWorkspaceKey } from '../../../../shared/workspace/identity/workspace-scope'
import { BotSidebarEntry, type BotSidebarEntryDrag } from './BotSidebarEntry'

export function BotSidebarVirtualEntryRow({
  entry,
  entryDrag,
  activeWorkspaceId,
  pendingRenameKey,
  onOpenBot,
  onClearRename
}: {
  entry: ReturnType<typeof getHostKeyedBotSidebarEntries>[number]
  entryDrag: BotSidebarEntryDrag | undefined
  activeWorkspaceId: string | null
  pendingRenameKey: string | null
  onOpenBot: () => void
  onClearRename: (entryId: string) => void
}): React.JSX.Element | null {
  if (entry.kind !== 'bot') {
    return null
  }
  return (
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
