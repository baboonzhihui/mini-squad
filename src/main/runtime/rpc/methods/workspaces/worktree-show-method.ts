import { defineMethod, notShared } from '../../core'
import { WorktreeShow } from '../../../../../shared/rpc-contract/workspaces/worktree-params'
import { folderWorkspaceKey } from '../../../../../shared/workspace/identity/workspace-scope'

export const WORKTREE_SHOW_METHOD = defineMethod({
  name: 'worktree.show',
  ...notShared('workspace'),
  params: WorktreeShow,
  handler: async (params, { runtime }) => {
    const worktree = await runtime.showManagedWorktree(params.worktree, undefined, {
      matchFolders: params.matchFolderWorkspaces === true
    })
    const squadManager = runtime.bots.systemBot('squad-manager')
    const isSquadManagerHome =
      squadManager !== null && folderWorkspaceKey(squadManager.folderWorkspaceId) === worktree.id
    return {
      worktree,
      ...(runtime.readBotWorkspacePlace(worktree.id, worktree.hostId) !== null
        ? { botOwned: true as const }
        : {}),
      ...(isSquadManagerHome ? { systemBotRole: 'squad-manager' as const } : {})
    }
  }
})
