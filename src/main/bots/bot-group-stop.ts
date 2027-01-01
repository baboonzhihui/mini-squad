import { botGroupRemoteKey, botGroupRoom } from '../../shared/bots/bot-group'
import { runKeyedSerializedOperation } from '../../shared/concurrency/keyed-serialized-operations'
import { requireStructuredHost } from './bot-chat-session'
import { cancelBotSessionTurn } from './bot-session-cancel'
import type { BotGroupRuntime } from './bot-group-runtime'
import { BotFailureError } from '../../shared/bots/bot-failure-copy'
import { recordTurnError } from './bot-group-delivery'
import { takeOverHandoffs } from './bot-group-handoff-hold'
import { stoppedGroupQueuedMessage } from './bot-group-stopped-turn'
import { BOT_PAUSE_CALLER } from '../native-chat/agent-session-journal/queued-messages/queued-message-pause'
import type { StructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-host'
import { endMemoryQueuedTurns } from './bot-group-memory-stop'

/** The cutoff and the cancels are one room operation, so a send at the new revision cannot start
 *  a turn that a late cancel then stops. */
export function stopBotGroup(
  groups: BotGroupRuntime,
  groupId: string,
  botId?: string,
  threadId?: string,
  options?: { reason?: 'paused' }
) {
  const paused = options?.reason === 'paused'
  return runKeyedSerializedOperation(groups.queues, groupId, async () => {
    const group = groups.store.get(groupId)
    const previous = botGroupRoom(group, threadId)
    const sequence = groups.store.roomMessages(groupId, threadId, 1)[0]?.sequence ?? 0
    const stopping = (member: { botId: string }) => !botId || member.botId === botId
    const members = previous.members.map((member) =>
      stopping(member) ? { ...member, stoppedThroughSequence: sequence } : member
    )
    // Remote members can't be stopped from here: their unanswered asks only say so.
    for (const message of groups.store.roomMessages(groupId, threadId, 40)) {
      const stops = (ask: NonNullable<typeof message.remoteAsks>[number]) =>
        !ask.reply && !ask.stopped && stopping({ botId: botGroupRemoteKey(ask) })
      if (message.remoteAsks?.some(stops)) {
        groups.store.update({
          ...message,
          remoteAsks: message.remoteAsks.map((ask) =>
            stops(ask) ? { ...ask, stopped: true as const } : ask
          )
        })
      }
    }
    groups.store.put({
      ...group,
      revision: group.revision + 1,
      ...(threadId
        ? {
            threads: group.threads?.map((thread) =>
              thread.id === threadId ? { ...thread, members } : thread
            )
          }
        : { members })
    })
    takeOverHandoffs(groups, groupId, threadId, (held) => stopping({ botId: held }))
    endMemoryQueuedTurns(
      groups,
      paused ? 'groupBotPausedNotStarted' : 'groupTurnInactive',
      (message, turn) =>
        message.groupId === groupId && message.threadId === threadId && stopping(turn)
    )
    groups.memoryQueue.touch(groupId)
    groups.changed(group.id)
    if (!botId && !threadId) {
      groups.hiddenWindows.stop(groupId)
    }
    const host = await requireStructuredHost(groups.runtime)
    const stopped = previous.members.filter(stopping)
    const cancelled = await Promise.all(
      stopped.map(({ sessionId }) =>
        cancelBotSessionTurn(
          host,
          paused ? BOT_PAUSE_CALLER : `bot-group-stop:${groupId}`,
          sessionId
        )
      )
    )
    await returnStoppedQueuedCards(
      groups,
      host,
      stopped.map(({ sessionId }) => sessionId),
      group.id,
      paused ? 'groupBotPausedNotStarted' : 'groupTurnInactive'
    )
    return cancelled
  })
}

/** A queued card of a stopped turn returns as stopped, and its room turn reads not started: both at the Stop. */
async function returnStoppedQueuedCards(
  groups: BotGroupRuntime,
  host: StructuredAgentSessionHost,
  sessionIds: readonly string[],
  groupId: string,
  failureCode:
    | 'groupTurnInactive'
    | 'groupBotPaused'
    | 'groupBotPausedNotStarted' = 'groupTurnInactive'
): Promise<void> {
  let returned = false
  for (const sessionId of sessionIds) {
    const { journal } = await host.conversation(sessionId)
    const stopped = (await journal.queuedMessages.list()).flatMap((card) => {
      const message =
        card.state === 'waiting'
          ? stoppedGroupQueuedMessage(groups, sessionId, card.messageId)
          : undefined
      return message ? [{ message, operationId: card.messageId, command: card.body.command }] : []
    })
    if (stopped.length === 0) {
      continue
    }
    const ids = (commands: boolean) =>
      stopped
        .filter(({ command }) => (command !== undefined) === commands)
        .map(({ operationId }) => operationId)
    await journal.queuedMessages.returnStopped(ids(false))
    await journal.queuedMessages.withdraw(ids(true))
    for (const { message, operationId } of stopped) {
      recordTurnError(groups, message.id, operationId, new BotFailureError(failureCode))
    }
    returned = true
  }
  if (returned) {
    groups.changed(groupId)
  }
}
