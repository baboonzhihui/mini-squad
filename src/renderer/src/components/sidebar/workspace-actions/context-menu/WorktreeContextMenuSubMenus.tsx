import { WorktreeRemoveParentMenuItem } from './WorktreeRemoveParentMenuItem'
import { Copy, FolderTree, GitBranchPlus, GitFork, Workflow } from 'lucide-react'
import {
  DropdownMenuItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger
} from '@/components/ui/dropdown-menu'
import { useTranslate } from '@/i18n/use-translate'
import type { WorktreeContextMenuModel } from './use-worktree-context-menu-model'
import {
  getWorktreeParentPickerLabel,
  isWorktreeParentPickerDisabled
} from './worktree-context-menu-policy'

export function WorktreeCopySubMenu({ model }: { model: WorktreeContextMenuModel }) {
  const t = useTranslate()
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger disabled={model.isDeleting}>
        <Copy className="size-3.5" />
        {t('auto.components.sidebar.WorktreeContextMenu.copySubmenu', 'Copy')}
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent>
        <DropdownMenuItem onSelect={model.handleCopyPath} disabled={model.isDeleting}>
          <Copy className="size-3.5" />
          {t('auto.components.sidebar.WorktreeContextMenu.copyPathOption', 'Path')}
        </DropdownMenuItem>
        <DropdownMenuItem onSelect={model.handleCopyName} disabled={model.isDeleting}>
          <Copy className="size-3.5" />
          {t('auto.components.sidebar.WorktreeContextMenu.copyNameOption', 'Worktree Name')}
        </DropdownMenuItem>
        {model.worktree.firstAgentMessageRenameError ? (
          <DropdownMenuItem onSelect={model.handleCopyRenameError} disabled={model.isDeleting}>
            <Copy className="size-3.5" />
            {t('auto.components.sidebar.WorktreeContextMenu.copyAutoNameError', 'Auto-Name Error')}
          </DropdownMenuItem>
        ) : null}
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  )
}

export function WorktreeLineageSubMenu({ model }: { model: WorktreeContextMenuModel }) {
  const t = useTranslate()
  const { isDeleting, validParentWorktreeId, hasParentLink } = model
  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger disabled={isDeleting}>
        <GitFork className="size-3.5" />
        {t('auto.components.sidebar.WorktreeContextMenu.lineageSubmenu', 'Parent & Children')}
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent>
        {model.canCreateChildWorktree ? (
          <DropdownMenuItem onSelect={model.handleNewChildWorktree} disabled={isDeleting}>
            <GitBranchPlus className="size-3.5" />
            {t(
              'auto.components.sidebar.WorktreeContextMenu.newChildWorktree',
              'New Child Worktree...'
            )}
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuItem
          onSelect={model.handleOpenParentPicker}
          disabled={isWorktreeParentPickerDisabled({
            isDeleting,
            eligibleParentCount: model.eligibleParentCount
          })}
        >
          <FolderTree className="size-3.5" />
          {getWorktreeParentPickerLabel(validParentWorktreeId, t)}
        </DropdownMenuItem>
        {validParentWorktreeId ? (
          <DropdownMenuItem onSelect={model.handleOpenParent} disabled={isDeleting}>
            <Workflow className="size-3.5" />
            {t('auto.components.sidebar.WorktreeContextMenu.8d9cd19d09', 'Open Parent Worktree')}
          </DropdownMenuItem>
        ) : null}
        {hasParentLink ? (
          <WorktreeRemoveParentMenuItem
            worktree={model.worktree}
            onSelect={model.handleRemoveParentLink}
            disabled={isDeleting}
          />
        ) : null}
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  )
}
