// Pausing a bot stops what it runs now: each of its chats and group seats via that chat's own Stop.
import type { Bot } from '../../shared/bot-types'
import { botGroupSendOperation, isBotGroupMemberSession } from '../../shared/bots/bot-group'
import { BotFailureError } from '../../shared/bots/bot-failure-copy'
import { BOT_PAUSE_CALLER } from '../native-chat/agent-session-journal/queued-messages/queued-message-pause'
import type { StructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-host'
import { getStructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-registry'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { recordTurnError } from './bot-group-delivery'
import { loadedBotGroups } from './bot-group-runtime'
import { pausedBotOfChat } from './bot-paused-mail'
import { cancelBotSessionTurn } from './bot-session-cancel'
import { endMemoryQueuedTurns } from './bot-group-memory-stop'

/** Stops every running, starting or prompting chat and group seat of `bot`. Workers go on. */
export async function stopPausedBot(
  runtime: OrcaRuntimeService,
  bot: Pick<Bot, 'id'>
): Promise<void> {
  const groups = loadedBotGroups(runtime)
  if (groups) {
    endMemoryQueuedTurns(
      groups,
      'groupBotPausedNotStarted',
      (_message, turn) => turn.botId === bot.id
    )
  }
  const host = getStructuredAgentSessionHost()
  if (!host) {
    return
  }
  const open = new Set([...host.loadedSessionIds(), ...host.startingSessionIds()])
  const stops = [...open].map(async (sessionId) => {
    if (pausedBotOfChat(runtime, sessionId)?.id === bot.id) {
      await stopChat(runtime, host, sessionId)
    }
  })
  for (const stop of await Promise.allSettled(stops)) {
    if (stop.status === 'rejected') {
      console.warn("[bots] could not stop a paused bot's chat", stop.reason)
    }
  }
}

async function activeSeatOperationIds(
  host: StructuredAgentSessionHost,
  sessionId: string
): Promise<string[]> {
  const reads = await host.journalReads(sessionId)
  const ops = new Set<string>()
  const running = await reads.runningTurn({ root: true })
  if (running) {
    const send = await reads.acceptedSendOfRow(running.item.itemId)
    const op = send && botGroupSendOperation(send)
    if (op) {
      ops.add(op)
    }
  }
  for (const pending of await reads.pendingSubmissions()) {
    ops.add(pending.queuedMessageId ?? pending.clientMessageId)
  }
  return [...ops]
}

async function stopChat(
  runtime: OrcaRuntimeService,
  host: StructuredAgentSessionHost,
  sessionId: string
): Promise<void> {
  const isSeat = isBotGroupMemberSession(sessionId)
  const groups = isSeat ? loadedBotGroups(runtime) : undefined
  // Enqueue the Stop before any await so a quick Resume + send cannot race ahead of it.
  const stopPromise = cancelBotSessionTurn(host, BOT_PAUSE_CALLER, sessionId, {
    onlyRunning: true
  })
  const activeOpsPromise =
    isSeat && groups ? activeSeatOperationIds(host, sessionId).catch(() => []) : Promise.resolve([])
  const [stopped, activeOps] = await Promise.all([stopPromise, activeOpsPromise])
  await host.releaseIdleSession(sessionId, true)
  if (!stopped.ok) {
    throw new Error(stopped.refusal.message)
  }
  if (isSeat && groups && stopped.value.cancelled && activeOps.length > 0) {
    const found = groups.store.memberOf(sessionId)
    if (found) {
      const error = new BotFailureError('groupBotPaused')
      let changed = false
      for (const operationId of activeOps) {
        const message = groups.store.operationMessage(operationId)
        if (message && message.turns.some((turn) => turn.operationId === operationId)) {
          recordTurnError(groups, message.id, operationId, error)
          changed = true
        }
      }
      if (changed) {
        groups.changed(found.group.id)
      }
    }
  }
}
