import { describe, expect, it } from 'vitest'
import { SQUAD_MANAGER_NOTIFICATION_PANE_KEY } from '../../shared/bots/bot-notification-pane-keys'
import { getDefaultNotificationSettings } from '../../shared/notifications/notification-settings-defaults'
import { LOCAL_EXECUTION_HOST_ID } from '../../shared/execution-host/execution-host'
import type { FolderWorkspace } from '../../shared/folder-workspaces/folder-workspace-types'
import { folderWorkspaceKey } from '../../shared/workspace/identity/workspace-scope'
import { createStructuredAttentionMobileDelivery } from '../runtime/agent-session/lifecycle/structured-agent-session-mobile-attention'
import type { MobileNotificationDispatchEvent } from '../runtime/push/notifications/runtime-mobile-notification-controller'
import type { RuntimeStore } from '../runtime/construction/runtime-store-contract'
import { buildRuntimeWorktreePsSummaries } from '../runtime/workspaces/process-listing/runtime-worktree-ps-summaries'
import { makeTestBot } from './bot.test-fixture'

function makeFolder(id: string): FolderWorkspace {
  return {
    id,
    projectGroupId: 'pg-demo',
    name: id,
    folderPath: `/folders/${id}`,
    connectionId: null,
    executionHostId: 'local',
    linkedTask: null,
    comment: '',
    isArchived: false,
    isUnread: false,
    isPinned: false,
    sortOrder: 0,
    lastActivityAt: 10,
    createdAt: 1,
    updatedAt: 1
  }
}

describe('squad-manager mobile guards', () => {
  it('omits hidden system bot homes (such as squad-manager) from worktree.ps summaries', () => {
    const regularHome = 'folder-home-nova'
    const managerHome = 'folder-home-squad-manager'
    const bots = [
      makeTestBot({ id: 'bot-nova', name: 'Nova', folderWorkspaceId: regularHome }),
      makeTestBot({
        id: 'bot-squad-manager',
        name: '管家',
        folderWorkspaceId: managerHome,
        systemRole: 'squad-manager'
      })
    ]
    const folders = [makeFolder(regularHome), makeFolder(managerHome)]
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the summaries read only these members of the store.
    const store = {
      getRepos: () => [],
      getProjectGroups: () => [{ id: 'pg-demo', name: 'Demo Group' }],
      getBots: () => bots,
      getFolderWorkspaces: () => folders,
      getAllCrossStoreWorkspaceLineage: () => ({}),
      getAllWorkspaceLineage: () => ({}),
      getAllWorktreeMeta: () => ({}),
      getGitHubCache: () => undefined
    } as unknown as RuntimeStore

    const summaries = buildRuntimeWorktreePsSummaries({
      store,
      resolvedWorktrees: [],
      platformByRepoId: new Map()
    })
    const ids = [...summaries.values()].map((entry) => entry.worktreeId)
    expect(ids).toContain(folderWorkspaceKey(regularHome))
    expect(ids).not.toContain(folderWorkspaceKey(managerHome))
  })

  it('rewrites squad-manager home attention notifications to the desktop-only pane sentinel', () => {
    const dispatched: MobileNotificationDispatchEvent[] = []
    const delivery = createStructuredAttentionMobileDelivery({
      readNotificationSettings: () => ({
        ...getDefaultNotificationSettings(),
        suppressWhenFocused: false
      }),
      readWorkspaceLabels: () => ({ worktreeLabel: '管家' }),
      isMuted: () => false,
      readOrchestration: () => undefined,
      isSquadManagerHome: (workspaceId) => workspaceId === 'folder:mgr-home',
      dispatch: (event) => dispatched.push(event),
      reconcile: () => {},
      now: () => 1_700_000_000_000
    })

    delivery.deliver(
      {
        type: 'completion',
        completion: {
          journalCursor: { epoch: 'e1', sequence: 1 },
          sessionId: 'sess-mgr',
          turnId: 'turn-1',
          scope: {
            executionHostId: LOCAL_EXECUTION_HOST_ID,
            wslDistro: null,
            workspaceId: 'folder:mgr-home',
            workspaceKind: 'folder'
          },
          outcome: 'success',
          completedAt: 1_700_000_000_000
        }
      },
      undefined
    )

    expect(dispatched).toHaveLength(1)
    expect(dispatched[0]).toMatchObject({
      worktreeId: 'folder:mgr-home',
      paneKey: SQUAD_MANAGER_NOTIFICATION_PANE_KEY
    })
  })
})
