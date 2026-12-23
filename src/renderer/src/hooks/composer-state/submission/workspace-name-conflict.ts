import { translate } from '@/i18n/i18n'
import type { AppState } from '@/store/types'
import {
  selectFolderWorkspaces,
  selectWorktreesByRepo
} from '@/store/workspaces/catalog/workspace-record-fields'

export function workspaceNameConflict(
  state: AppState,
  target: { repoId: string } | { folderId: string },
  name: string
) {
  const key = name.normalize('NFC').trim().toLowerCase()
  const matches = (candidate: string) => candidate.normalize('NFC').trim().toLowerCase() === key
  const duplicate =
    'folderId' in target
      ? selectFolderWorkspaces(state)?.some(
          (folder) => folder.projectGroupId === target.folderId && matches(folder.name)
        )
      : (selectWorktreesByRepo(state)[target.repoId] ?? []).some((worktree) =>
          matches(worktree.displayName || worktree.path.split(/[\\/]/).pop() || '')
        ) ||
        Object.values(state.pendingWorktreeCreations).some(
          ({ status, request }) =>
            status === 'creating' &&
            request.repoId === target.repoId &&
            matches(request.displayName || request.name)
        )
  if (!duplicate) {
    return null
  }
  return {
    title: translate('auto.components.NewWorkspaceComposerCard.0ee17638fe', 'Workspace name'),
    message: translate(
      'bots.groups.duplicateWorkspace',
      'A workspace with this name already exists in this project. Choose another name.'
    )
  }
}
