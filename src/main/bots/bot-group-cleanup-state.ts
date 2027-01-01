import {
  botGroupRoomMembers,
  botGroupSessionIds,
  findBotGroupRoomOfSession,
  isBotGroupMemberSession,
  type BotGroup
} from '../../shared/bots/bot-group'
import { BotFailureError } from '../../shared/bots/bot-failure-copy'
import { runKeyedSerializedOperation } from '../../shared/concurrency/keyed-serialized-operations'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { getStructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { AgentSessionJournalError } from '../native-chat/agent-session-journal/writing/journal-write-guards'
import { arbitrationRuns, isHold, openHandoffHold, released } from './bot-group-handoff-hold'
import type { BotGroupRuntime } from './bot-group-runtime'
import { BotGroupStore } from './bot-group-store'
import { endMemoryQueuedTurns } from './bot-group-memory-stop'

/** True when the group has a valid positive archive timestamp. */
export function isBotGroupArchived(
  group: Pick<BotGroup, 'archivedAt'> | null | undefined
): boolean {
  return (
    typeof group?.archivedAt === 'number' &&
    Number.isFinite(group.archivedAt) &&
    group.archivedAt > 0
  )
}

function allGroupRooms(group: Pick<BotGroup, 'threads'>): (string | undefined)[] {
  return [undefined, ...(group.threads ?? []).map((thread) => thread.id)]
}

export function hasInFlightArbitration(groups: BotGroupRuntime, group: BotGroup): boolean {
  for (const threadId of allGroupRooms(group)) {
    for (const line of groups.store.roomMessages(group.id, threadId, 20)) {
      if (!isHold(line)) {
        continue
      }
      const arbitration = line.pausedHandoff.arbitration
      if (arbitration?.state === 'judging' && arbitrationRuns.has(arbitration.id)) {
        return true
      }
    }
  }
  return false
}

function hasActiveDeliveryOrPending(
  groups: BotGroupRuntime,
  group: BotGroup,
  ignoreMemoryQueue: boolean
): boolean {
  if (
    groups.store
      .pending()
      .some(
        ({ message, turn }) =>
          message.groupId === group.id &&
          (!ignoreMemoryQueue || !groups.memoryQueue.has(turn.operationId))
      )
  ) {
    return true
  }
  if (groups.deliveries.size > 0) {
    for (const threadId of allGroupRooms(group)) {
      for (const message of groups.store.roomMessages(group.id, threadId, 40)) {
        if (message.turns.some((turn) => groups.deliveries.has(turn.operationId))) {
          return true
        }
      }
    }
  }
  return false
}

/** True when any member session is working, has a pending/in-flight turn, or arbitration is running.
 *  Fails closed when a live session check cannot be read. */
export async function hasActiveBotGroupMembers(
  groups: BotGroupRuntime,
  group: BotGroup,
  ignoreMemoryQueue = false
): Promise<boolean> {
  if (
    hasActiveDeliveryOrPending(groups, group, ignoreMemoryQueue) ||
    hasInFlightArbitration(groups, group)
  ) {
    return true
  }
  const host = getStructuredAgentSessionHost()
  if (!host?.currentWork) {
    return false
  }
  const sessionIds = [
    ...new Set(
      botGroupRoomMembers(group)
        .flat()
        .map((member) => member.sessionId)
    )
  ]
  for (const sessionId of sessionIds) {
    try {
      const work = await host.currentWork(sessionId)
      if (work && (work.working() || work.activeTurn() !== null || work.owesAnySend())) {
        return true
      }
    } catch (error) {
      if (error instanceof AgentSessionJournalError && error.code === 'journal_closed') {
        continue
      }
      // Unreadable live state fails closed so cleanup never archives or deletes active work.
      return true
    }
  }
  return false
}

function hasOpenArbitrationHold(groups: BotGroupRuntime, group: BotGroup): boolean {
  if (openHandoffHold(groups, group) !== null) {
    return true
  }
  for (const thread of group.threads ?? []) {
    const lines = groups.store.roomMessages(group.id, thread.id, 20)
    const post = lines.findLastIndex((line) => line.author.kind === 'owner' && !line.automationRun)
    const line = lines.slice(post + 1).findLast(isHold)
    const state = line?.pausedHandoff.arbitration?.state
    if (line && !released(line) && state !== 'taken-over') {
      return true
    }
  }
  return false
}

function hasOpenRemoteAsk(groups: BotGroupRuntime, group: BotGroup): boolean {
  for (const threadId of allGroupRooms(group)) {
    for (const message of groups.store.roomMessages(group.id, threadId, 40)) {
      if (
        message.remoteAsks?.some(
          (ask) =>
            !ask.reply &&
            !ask.stopped &&
            (ask.state === 'sent' || ask.state === 'sending' || ask.state === 'unknown')
        )
      ) {
        return true
      }
    }
  }
  return false
}

/** True when the group has unanswered owner questions, needs_you items, open handoff holds, or
 *  unanswered prompts. Fails closed when a question store cannot be read. */
export async function hasUnansweredBotGroupQuestions(
  groups: BotGroupRuntime,
  group: BotGroup
): Promise<boolean> {
  if (hasOpenArbitrationHold(groups, group) || hasOpenRemoteAsk(groups, group)) {
    return true
  }
  const host = getStructuredAgentSessionHost()
  if (host?.currentWork) {
    const sessionIds = [
      ...new Set(
        botGroupRoomMembers(group)
          .flat()
          .map((member) => member.sessionId)
      )
    ]
    for (const sessionId of sessionIds) {
      try {
        const work = await host.currentWork(sessionId)
        if (work?.hasActionablePrompt()) {
          return true
        }
      } catch (error) {
        if (error instanceof AgentSessionJournalError && error.code === 'journal_closed') {
          continue
        }
        return true
      }
    }
  }
  const { botItems } = groups.runtime
  if (botItems?.existingStore) {
    try {
      const store = await botItems.existingStore(false)
      if (store) {
        const chatIds = [...new Set(botGroupSessionIds([group, ...(group.threads ?? [])]))]
        const botIds = [
          ...new Set(
            botGroupRoomMembers(group)
              .flat()
              .map((member) => member.botId)
          )
        ]
        if (chatIds.length > 0 && botIds.length > 0) {
          for (const botId of botIds) {
            const page = await store.list({
              botId,
              chatIds,
              statuses: ['needs_you'],
              limit: 1
            })
            if (page.items.length > 0) {
              return true
            }
          }
        }
      }
    } catch {
      return true
    }
  }
  return false
}

export function archiveBotGroup(groups: BotGroupRuntime, groupId: string, now = Date.now()) {
  return runKeyedSerializedOperation(groups.queues, groupId, async () => {
    const group = groups.store.get(groupId)
    if (isBotGroupArchived(group)) {
      return group
    }
    if (await hasActiveBotGroupMembers(groups, group, true)) {
      throw new BotFailureError('groupBusyCannotArchive')
    }
    const archived = groups.store.archive(groupId, now)
    groups.finalChecks.groupRetired()
    endMemoryQueuedTurns(groups, 'groupArchived', (message) => message.groupId === groupId)
    groups.changed(groupId)
    return archived
  })
}

export function restoreBotGroup(groups: BotGroupRuntime, groupId: string, now = Date.now()) {
  return runKeyedSerializedOperation(groups.queues, groupId, async () => {
    const restored = groups.store.restore(groupId, now)
    groups.changed(groupId)
    return restored
  })
}

export function setBotGroupKeep(
  groups: BotGroupRuntime,
  groupId: string,
  keep: boolean,
  now = Date.now()
) {
  return runKeyedSerializedOperation(groups.queues, groupId, async () => {
    const updated = groups.store.setKeepFromCleanup(groupId, keep, now)
    groups.changed(groupId)
    return updated
  })
}

export function recordBotGroupActivityForItems(
  runtime: Partial<Pick<OrcaRuntimeService, 'getExistingOrchestrationDb'>>,
  items: readonly { chatId?: string; lastActivityAt?: number }[]
): void {
  const groupItems = items.filter((item): item is { chatId: string; lastActivityAt?: number } =>
    isBotGroupMemberSession(item.chatId)
  )
  const orchestration = groupItems.length > 0 ? runtime.getExistingOrchestrationDb?.() : null
  if (!orchestration) {
    return
  }
  const store = new BotGroupStore(orchestration)
  const groups = store.list()
  const now = Date.now()
  for (const item of groupItems) {
    const found = findBotGroupRoomOfSession(groups, item.chatId)
    if (found) {
      store.recordActivity(found.group.id, item.lastActivityAt ?? now)
    }
  }
}
