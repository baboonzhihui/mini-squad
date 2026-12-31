import { botGroupRoomMembers, botGroupSessionIds } from '../../shared/bots/bot-group'
import { isOrcaSessionId } from '../../shared/agent-session/identity/orca-session-address'
import { runKeyedSerializedOperation } from '../../shared/concurrency/keyed-serialized-operations'
import { getStructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { deleteBotGroupMemberSession } from '../native-chat/chat-deletion/orca-chat-delete'
import { closeStructuredAgentSessionChild } from '../runtime/agent-session/lifecycle/structured-agent-session-close'
import { createCanonicalOrcaSessionResolver } from '../runtime/orchestration/addressing/session-lineage/canonical-orca-session-id'
import { readAgentSessionRecordStore } from '../runtime/orchestration/addressing/session-lineage/structured-session-lineage'
import { sharedTempWorktreeManager } from '../squad/temp-worktree-manager'
import { findGroupCopy } from './bot-group-copy'
import type { BotGroupRuntime } from './bot-group-runtime'
import { publishMembershipRevocation } from './bot-group-membership-revocation'
import { removeBotGroupHome } from './bot-home-workspace'

/** Removes the room's rows first, so no queued turn is admitted while its sessions and items are purged. */
export function deleteBotGroup(groups: BotGroupRuntime, groupId: string): Promise<void> {
  return runKeyedSerializedOperation(groups.queues, groupId, () =>
    deleteBotGroupUnlocked(groups, groupId)
  )
}

/** Caller must already hold `groups.queues` for `groupId`. */
export async function deleteBotGroupUnlocked(
  groups: BotGroupRuntime,
  groupId: string
): Promise<void> {
  const group = groups.store.get(groupId)
  // Found before its row goes; one that can't be read stays where it is.
  const copy = await findGroupCopy(groups, group).catch(() => null)
  const { copy: savedCopy } = groups.code.shown(groupId)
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
  if (copy) {
    // Work found nowhere else keeps the copy and its branch; the owner was told so before deleting.
    await sharedTempWorktreeManager.removeIfSaved(copy)
    if (savedCopy) {
      groups.runtime.notifyWorktreesChanged(savedCopy.repoId)
    }
  }
}
