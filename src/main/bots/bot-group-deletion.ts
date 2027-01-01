import { botGroupRoomMembers, botGroupSessionIds } from '../../shared/bots/bot-group'
import { isOrcaSessionId } from '../../shared/agent-session/identity/orca-session-address'
import { runKeyedSerializedOperation } from '../../shared/concurrency/keyed-serialized-operations'
import { getStructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { deleteBotGroupMemberSession } from '../native-chat/chat-deletion/orca-chat-delete'
import { closeStructuredAgentSessionChild } from '../runtime/agent-session/lifecycle/structured-agent-session-close'
import { createCanonicalOrcaSessionResolver } from '../runtime/orchestration/addressing/session-lineage/canonical-orca-session-id'
import { readAgentSessionRecordStore } from '../runtime/orchestration/addressing/session-lineage/structured-session-lineage'
import { sharedTempWorktreeManager } from '../squad/temp-worktree-manager'
import { projectLeftoverRemoval } from '../squad/project-leftover-removal'
import { BotFailureError } from '../../shared/bots/bot-failure-copy'
import { losesMoreThanSeen, type CleanupSeen } from '../../shared/squad/cleanup-overview'
import { seenOfGroup } from './bot-group-cleanup-overview'
import { findGroupCopy, readGroupCode } from './bot-group-copy'
import type { BotGroupRuntime } from './bot-group-runtime'
import { publishMembershipRevocation } from './bot-group-membership-revocation'
import { removeBotGroupHome } from './bot-home-workspace'
import { closeGroupHiddenWindows } from './bot-group-hidden-windows'

/** Removes the room's rows first, so no queued turn is admitted while its sessions and items are purged. */
export function deleteBotGroup(
  groups: BotGroupRuntime,
  groupId: string,
  discardCode?: CleanupSeen
): Promise<{ codeKept: boolean }> {
  return runKeyedSerializedOperation(groups.queues, groupId, () =>
    deleteBotGroupUnlocked(groups, groupId, discardCode)
  )
}

/** Caller must already hold `groups.queues` for `groupId`. `discardCode`: its owner agreed to lose the
 *  code this describes; without it, code found nowhere else stays where it is. */
export async function deleteBotGroupUnlocked(
  groups: BotGroupRuntime,
  groupId: string,
  discardCode?: CleanupSeen
): Promise<{ codeKept: boolean }> {
  const group = groups.store.get(groupId)
  // Found before its row goes; one that can't be read stays where it is.
  const copy = await findGroupCopy(groups, group).catch(() => null)
  const { copy: savedCopy } = groups.code.shown(groupId)
  if (discardCode) {
    // Asked before anything is deleted, so an owner who saw less loses neither.
    const now = seenOfGroup(await readGroupCode(groups, groupId))
    if (!copy || !now || losesMoreThanSeen(discardCode, now)) {
      throw new BotFailureError('groupCodeChanged')
    }
  }
  const members = botGroupRoomMembers(group).flat()
  const rawSessionIds = [...new Set(botGroupSessionIds([group, ...(group.threads ?? [])]))]
  const memberBotIds = [...new Set(members.map((member) => member.botId))]
  const chatIdsToForget = new Set<string>(rawSessionIds)
  const recordStore = getStructuredAgentSessionHost()?.deps?.store
    ? readAgentSessionRecordStore()
    : null
  if (recordStore) {
    const resolveRoot = createCanonicalOrcaSessionResolver(recordStore)
    for (const sessionId of rawSessionIds) {
      if (isOrcaSessionId(sessionId)) {
        chatIdsToForget.add(resolveRoot(sessionId))
      }
    }
  }
  groups.store.deleteGroup(groupId)
  groups.finalChecks.groupRetired()
  groups.untrackHomeFolderId?.(group.folderWorkspaceId)
  publishMembershipRevocation(members)
  groups.changed()
  const hasHost = typeof groups.runtime.ensureStructuredAgentSessionHost === 'function'
  await Promise.allSettled(
    rawSessionIds.map(async (sessionId) => {
      if (!hasHost) {
        return
      }
      const result = await deleteBotGroupMemberSession(groups.runtime, sessionId)
      if (result.deleted) {
        for (const deletedId of result.sessionIds) {
          chatIdsToForget.add(deletedId)
        }
        if (result.chatId) {
          chatIdsToForget.add(result.chatId)
        }
        return
      }
      await closeStructuredAgentSessionChild(sessionId, {
        runtime: groups.runtime,
        chatGone: true,
        skipBotHandover: true
      }).catch(() => undefined)
    })
  )
  await groups.runtime.botItems
    ?.forgetChats([...chatIdsToForget])
    .catch((error: unknown) => console.warn('[bots] failed to forget deleted group items', error))
  if (memberBotIds.length > 0) {
    groups.runtime.notifyBotsChanged?.({ botIds: memberBotIds, kinds: ['items', 'chats'] })
  }
  await removeBotGroupHome(groups.runtime, group)
  if (!copy) {
    return { codeKept: false }
  }
  await closeGroupHiddenWindows(copy.worktreePath).catch((error: unknown) =>
    console.warn('[bot-groups] could not close the room’s hidden windows before deletion', error)
  )
  // Work found nowhere else keeps the copy and its branch, unless its owner agreed to lose it.
  const { removed } = discardCode
    ? await projectLeftoverRemoval.copy(copy, discardCode)
    : await sharedTempWorktreeManager.removeIfSaved(copy)
  if (savedCopy) {
    groups.runtime.notifyWorktreesChanged(savedCopy.repoId)
  }
  return { codeKept: !removed }
}
