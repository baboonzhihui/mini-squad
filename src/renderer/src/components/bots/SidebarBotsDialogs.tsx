import type { BotGroup } from '../../../../shared/bots/bot-group'
import {
  LazyBatchCreateSquadDialog,
  LazyBotGroupMembersDialog,
  LazyImportBotDialog,
  LazyNewBotDialog
} from './lazy-bot-dialogs'

export function SidebarBotsDialogs({
  batchSquadOpen,
  onBatchSquadOpenChange,
  newBotOpen,
  onNewBotOpenChange,
  importOpen,
  onImportOpenChange,
  editingGroup,
  onCloseEditingGroup,
  onCreated
}: {
  batchSquadOpen: boolean
  onBatchSquadOpenChange: (open: boolean) => void
  newBotOpen: boolean
  onNewBotOpenChange: (open: boolean) => void
  importOpen: boolean
  onImportOpenChange: (open: boolean) => void
  editingGroup: BotGroup | 'new' | null
  onCloseEditingGroup: () => void
  onCreated: () => void
}): React.JSX.Element {
  return (
    <>
      {batchSquadOpen ? (
        <LazyBatchCreateSquadDialog
          open={batchSquadOpen}
          onOpenChange={onBatchSquadOpenChange}
          onCreated={onCreated}
        />
      ) : null}
      {newBotOpen ? (
        <LazyNewBotDialog
          open={newBotOpen}
          onOpenChange={onNewBotOpenChange}
          onCreated={onCreated}
          onImport={() => onImportOpenChange(true)}
        />
      ) : null}
      {importOpen ? (
        <LazyImportBotDialog
          open={importOpen}
          onOpenChange={onImportOpenChange}
          onCreated={onCreated}
        />
      ) : null}
      {editingGroup ? (
        <LazyBotGroupMembersDialog
          group={editingGroup === 'new' ? undefined : editingGroup}
          onClose={onCloseEditingGroup}
        />
      ) : null}
    </>
  )
}
