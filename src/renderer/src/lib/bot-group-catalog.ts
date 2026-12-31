import { findBotGroupRoom, type BotGroup } from '../../../shared/bots/bot-group'
import type {
  CleanupGroup,
  CleanupMergeOutcome,
  CleanupSeen
} from '../../../shared/squad/cleanup-overview'
import { botGroupBoundProjectId } from '../../../shared/bots/bot-group-project'
import { waitForPromiseWithSignal } from '../../../shared/concurrency/abort-signal-reason'
import { refreshBotHostGroups } from './bot-group-list'
import { botTarget, callBotRpc } from './bot-hosts'
import { runtimeTargetEnvironmentId } from '@/runtime/rpc/targets/runtime-client-target'
import { useAppStore } from '@/store'
import { translate } from '@/i18n/i18n'
import { selectExecutionHostDisplayLabel } from '@/runtime/hosts/display/execution-host-display-label'
import { folderWorkspaceKey } from '../../../shared/workspace/identity/workspace-scope'
import { ORCA_LAYOUT_OWNER_IS_MAIN } from '../../../shared/workspace-layout/layout-owner-switch'
import { openContentTabThroughLayoutOwner } from '@/runtime/workspace-layout/intents/layout-owner-content-tab-open'
import { createNonSecureContextUuid as createBrowserUuid } from '../../../shared/identifiers/non-secure-context-uuid'
import { cancelPendingBotThreadOpen } from './agent-session/open/bot-thread-open-lifecycle'
import { cancelPendingChatOpen } from './agent-session/open/chat-open-intent'
import { activateAndRevealFolderWorkspaceWithOutcome } from './workspace/activation/worktree-activation'
import type { AppState } from '../store/types'
import { selectFrontTab } from '../store/slices/tabs/active-tab-selection'
import { selectWorktreesByRepo } from '@/store/workspaces/catalog/workspace-record-fields'
import { readBots } from '@/lib/bot-catalog'
import type { Worktree } from '../../../shared/worktree/types'
import type { Tab } from '../../../shared/workspace-layout/tab-groups/tab-types'

/** It waits its turn behind the project's other merges. */
const MERGE_TIMEOUT_MS = 5 * 60_000

/** The real Project worktree a group's room runs in: its bound Project's main worktree, else null. */
export function resolveBotGroupProjectWorktree(
  state: AppState,
  group: Pick<BotGroup, 'projectId' | 'members'>
): Worktree | null {
  const projectId = botGroupBoundProjectId(group, readBots())
  if (!projectId) {
    return null
  }
  let fallback: Worktree | null = null
  for (const worktrees of Object.values(selectWorktreesByRepo(state) ?? {})) {
    for (const wt of worktrees) {
      if (wt.projectId !== projectId && wt.repoId !== projectId) {
        continue
      }
      if (wt.isMainWorktree) {
        return wt
      }
      fallback ??= wt
    }
  }
  return fallback
}

/** The workspace key (also the tab store key) where this group's rooms open: peer to the project's main worktree. */
export function botGroupWorkspaceKey(group: BotGroup): string {
  return folderWorkspaceKey(group.folderWorkspaceId)
}

/** The tab of one room: in the group's own folder workspace first, falling back to legacy worktree tabs. */
function findRoomTab(
  state: AppState,
  group: BotGroup,
  roomId: string
): { tab: Tab; workspace: string } | null {
  const worktree = resolveBotGroupProjectWorktree(state, group)
  const workspaces = [folderWorkspaceKey(group.folderWorkspaceId), worktree?.id].filter(
    (workspace): workspace is string => Boolean(workspace)
  )
  for (const workspace of workspaces) {
    const tab = state.unifiedTabsByWorktree[workspace]?.find(
      (candidate) => candidate.contentType === 'room' && candidate.entityId === roomId
    )
    if (tab) {
      return { tab, workspace }
    }
  }
  return null
}

function showRoomTab(workspace: string, tabId: string): void {
  const state = useAppStore.getState()
  const groupId = state.getTab(tabId)?.groupId
  if (groupId) {
    state.focusGroup(workspace, groupId)
  }
  state.activateTab(tabId, { worktreeId: workspace })
  state.setActiveTabType('agent-session', workspace)
}

/** Opens the group's home and focuses its room tab there, adding the tab the first time. */
export async function openBotGroup(group: BotGroup): Promise<void> {
  cancelPendingBotThreadOpen()
  cancelPendingChatOpen()
  await openBotGroupRoom(group, group.id, group.name)
}

/** A room whose home can't open; a blocked path has already shown its own notice. */
export class BotGroupRoomUnavailableError extends Error {
  constructor(
    message: string,
    readonly userNotified: boolean
  ) {
    super(message)
  }
}

/** Opens one room of the group, the original or a thread, focusing its tab or adding it. */
export async function openBotGroupRoom(
  group: BotGroup,
  roomId: string,
  label: string,
  current?: () => boolean,
  signal?: AbortSignal
): Promise<boolean> {
  try {
    await waitForPromiseWithSignal(
      useAppStore.getState().fetchFolderWorkspaces({
        runtimeEnvironmentId: runtimeTargetEnvironmentId(botTarget(group))
      }),
      signal
    )
  } catch (error) {
    if (current?.() !== false && !signal?.aborted) {
      throw error
    }
  }
  if (current?.() === false || signal?.aborted) {
    return false
  }
  const outcome = activateAndRevealFolderWorkspaceWithOutcome(group.folderWorkspaceId, {
    executionHostId: group.hostId,
    revealInSidebar: false
  })
  if ('refused' in outcome) {
    throw new BotGroupRoomUnavailableError(
      translate(
        'bots.groups.homeUnavailable',
        'The home workspace for “{{name}}” on {{host}} is unavailable.',
        {
          name: group.name,
          host: selectExecutionHostDisplayLabel(useAppStore.getState(), group.hostId)
        }
      ),
      outcome.refused.failureNotified
    )
  }
  const workspace = folderWorkspaceKey(group.folderWorkspaceId)
  const state = useAppStore.getState()
  const existing = findRoomTab(state, group, roomId)
  if (existing) {
    showRoomTab(existing.workspace, existing.tab.id)
    return true
  }
  const drawHere = (tabId?: string): string =>
    state.createUnifiedTab(workspace, 'room', {
      ...(tabId ? { id: tabId } : {}),
      entityId: roomId,
      executionHostId: group.hostId,
      label
    }).id
  const groupId = ORCA_LAYOUT_OWNER_IS_MAIN
    ? (state.activeGroupIdByWorktree[workspace] ?? state.ensureWorktreeRootGroup(workspace))
    : undefined
  if (groupId) {
    const tabId = createBrowserUuid()
    const sent = openContentTabThroughLayoutOwner(state, {
      worktreeId: workspace,
      entityId: roomId,
      command: { type: 'openRoomTab', tabId, botGroupId: roomId, groupId },
      facts: { label },
      shown: (shownId) => showRoomTab(workspace, shownId),
      drawHere: () => drawHere(tabId)
    })
    if (sent) {
      return true
    }
  }
  showRoomTab(workspace, drawHere())
  return true
}

/** The room in front, the group's or a thread's, for the sidebar's current row. */
export function selectActiveBotGroupRoomId(state: AppState): string | null {
  const tab = selectFrontTab(state)
  return tab?.contentType === 'room' ? tab.entityId : null
}

/** Whether the group's row is the current one: its room in front, or a file opened on its page. */
export function isBotGroupPageActive(state: AppState, group: BotGroup): boolean {
  const roomId = selectActiveBotGroupRoomId(state)
  if (roomId !== null) {
    return findBotGroupRoom([group], roomId) !== null
  }
  return (
    selectFrontTab(state) !== null &&
    state.activeWorkspaceKey === folderWorkspaceKey(group.folderWorkspaceId)
  )
}

function closeBotGroupTabs(group: BotGroup): void {
  for (const roomId of [group.id, ...(group.threads ?? []).map((thread) => thread.id)]) {
    const room = findRoomTab(useAppStore.getState(), group, roomId)
    if (room) {
      useAppStore.getState().closeUnifiedTab(room.tab.id)
    }
  }
}

/** Deletes the group on its host, then closes its room tab. `discardCode`: its code goes too, as its
 *  owner was shown it. True when code stayed on that computer. */
export async function deleteBotGroup(
  group: BotGroup,
  discardCode?: CleanupSeen
): Promise<{ codeKept?: boolean }> {
  const { codeKept } = await callBotRpc<{ codeKept?: boolean }>(group, 'bots.groups.delete', {
    groupId: group.id,
    ...(discardCode ? { discardCode } : {})
  })
  closeBotGroupTabs(group)
  await refreshBotHostGroups(group.hostId)
  return { codeKept }
}

/** Archives the group on its host, then closes its room tab and refreshes the host list. */
export async function archiveBotGroup(group: BotGroup): Promise<BotGroup> {
  const { group: archived } = await callBotRpc<{ group: BotGroup }>(group, 'bots.groups.archive', {
    groupId: group.id
  })
  closeBotGroupTabs(group)
  await refreshBotHostGroups(group.hostId)
  return archived
}

/** Merges the group's code up to the commit its owner was shown; `thenArchive` archives it once merged. */
export async function mergeBotGroup(
  group: BotGroup,
  head: string,
  thenArchive = false
): Promise<CleanupMergeOutcome> {
  const { outcome } = await callBotRpc<{ outcome: CleanupMergeOutcome }>(
    group,
    'squad.cleanup.mergeGroup',
    { groupId: group.id, head, thenArchive },
    { timeoutMs: MERGE_TIMEOUT_MS }
  )
  if (thenArchive && outcome.kind === 'merged') {
    closeBotGroupTabs(group)
  }
  await refreshBotHostGroups(group.hostId)
  return outcome
}

/** Restores an archived group on its host and refreshes the host list. */
export async function restoreBotGroup(group: BotGroup): Promise<BotGroup> {
  const { group: restored } = await callBotRpc<{ group: BotGroup }>(group, 'bots.groups.restore', {
    groupId: group.id
  })
  await refreshBotHostGroups(group.hostId)
  return restored
}

/** Has the group work in its project's own folder, or back in a copy of its own. */
export async function setBotGroupDirectEdit(group: BotGroup, on: boolean): Promise<void> {
  await callBotRpc(group, 'bots.groups.setDirectEdit', { groupId: group.id, on })
  await refreshBotHostGroups(group.hostId)
}

/** A group's code, to-dos and questions as its host reads them now; null when it can't say. */
export async function readBotGroupCleanup(group: BotGroup): Promise<CleanupGroup | null> {
  try {
    const { groups } = await callBotRpc<{ groups: CleanupGroup[] }>(group, 'squad.cleanup.groups', {
      groupIds: [group.id]
    })
    return groups[0] ?? null
  } catch {
    return null
  }
}

/** Marks or unmarks a group as kept from automatic archive and delete. */
export async function setBotGroupKeep(group: BotGroup, keep: boolean): Promise<BotGroup> {
  const { group: updated } = await callBotRpc<{ group: BotGroup }>(group, 'bots.groups.setKeep', {
    groupId: group.id,
    keep
  })
  await refreshBotHostGroups(group.hostId)
  return updated
}
