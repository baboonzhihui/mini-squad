import { recordTurnError } from './bot-group-turn-error'
export { recordTurnError } from './bot-group-turn-error'
import { BotFailureError } from '../../shared/bots/bot-failure-copy'
import type { z } from 'zod'
import type { AgentJournalMessageItem } from '../../shared/agent-session/journal/agent-session-journal-types'
import {
  isBotGroupMemberSession,
  type BotGroupMessage,
  type BotGroupSend,
  type BotGroupTurn
} from '../../shared/bots/bot-group'
import { botGroupPostReach } from '../../shared/bots/bot-group-post-reach'
import { isBotGroupArchived } from './bot-group-cleanup-state'
import { groupHandoffBreaker } from './bot-group-handoff-breaker'
import { takeOverHandoffs } from './bot-group-handoff-hold'
import { settleMemberAgents } from './bot-group-member-agent'
import {
  assertGroupBotAgentEnabled,
  groupBotAgentDisabledError,
  isBotAgentEnabled
} from './bot-group-agent-enabled'
import { runKeyedSerializedOperation } from '../../shared/concurrency/keyed-serialized-operations'
import { agentSessionSendBodyFingerprint } from '../../shared/agent-session/requests/structured-agent-session-send-mutation'
import {
  getAgentSessionAttachmentClaimer,
  getAgentSessionAttachmentStore
} from '../native-chat/agent-session-attachments/agent-session-attachment-store-registry'
import { hasAttachmentStoreReference } from './bot-attachment-images'
import { admitBotGroupMessageAttachments, botGroupMessageSummary } from './bot-group-attachments'
import { requireStructuredHost } from './bot-chat-session'
import { structuredAgentSessionCompactBody } from '../native-chat/agent-session-wire/operations/structured-agent-session-command-turn'
import { assertBotRunWanted, botRunAdmission, type BotRunFields } from './bot-run-message-body'
import { requireGroupBots } from './bot-group-require-bots'
import type { BotGroupRuntime } from './bot-group-runtime'
export { readBotGroup } from './bot-group-transcript-read'
import { reserveGroupTurns } from './bot-group-turn-reservation'
import { groupOperationTurn, isGroupTurnStopped } from './bot-group-stopped-turn'
import { readBotGroupRoster } from './bot-group-roster'
import { botGroupTurnBody } from './bot-group-turn-body'
import { sendGroupTurnInMode } from './bot-group-follow-up-delivery'
import { resolveBotGroupProjectScope } from './bot-group-project-scope'
import { deliverRemoteAsks } from './bot-group-remote'
import { remoteAsksFor } from './bot-group-remote-question'
import { withGroupMemoryAdmission } from './bot-group-memory-queue'

export type SendBotGroupMessageOptions = {
  /** This host's own window sent: local dropped images are copied into the store. */
  local?: boolean
}

export async function sendBotGroupMessage(
  groups: BotGroupRuntime,
  input: z.infer<typeof BotGroupSend>,
  options: SendBotGroupMessageOptions = {}
): Promise<BotGroupMessage> {
  // The remote questions of a post stored by this call; a replayed send dispatches none.
  let remoteBodies: Map<string, string> | null = null
  const message = await runKeyedSerializedOperation(groups.queues, input.groupId, async () => {
    const existing = groups.store.message(input.messageId)
    if (existing) {
      if (
        existing.groupId !== input.groupId ||
        existing.threadId !== input.threadId ||
        existing.text !== input.text ||
        (existing.images?.length ?? 0) !== (input.images?.length ?? 0)
      ) {
        throw new BotFailureError('groupMessageIdReused')
      }
      return existing
    }
    let group = groups.store.room(input.groupId, input.threadId)
    if (isBotGroupArchived(group)) {
      throw new BotFailureError('groupArchived')
    }
    if (group.revision !== input.revision) {
      throw new BotFailureError('groupChangedBeforeSend')
    }
    if (group.members.length === 0) {
      throw new BotFailureError('groupEmptyBeforeSend')
    }
    const bots = requireGroupBots(
      groups,
      group.members.map((member) => member.botId)
    )
    const requestedImages = input.images ?? []
    const { audience, command } = botGroupPostReach(input.text, requestedImages.length, group, bots)
    await settleMemberAgents(groups, group.id, audience)
    group = groups.store.room(input.groupId, input.threadId)
    if (requestedImages.length > 0 || hasAttachmentStoreReference(input.text)) {
      await groups.runtime.ensureStructuredAgentSessionHost().catch(() => undefined)
    }
    const images = await admitBotGroupMessageAttachments(
      {
        store: getAgentSessionAttachmentStore(),
        local: options.local === true,
        claim: getAgentSessionAttachmentClaimer(),
        memberSessionIds: group.members.map((member) => member.sessionId)
      },
      input.text,
      requestedImages
    )
    const { turns, contexts, history, completed } = await reserveGroupTurns(
      groups,
      group,
      input.threadId,
      bots,
      audience
    )
    const remote = remoteAsksFor(
      group,
      audience,
      history,
      completed,
      { id: input.messageId, text: input.text, images, ...(command ? { command } : {}) },
      groups.store.get(group.id).name
    )
    const disabledTurns = new Map(
      turns.flatMap((turn) =>
        isBotAgentEnabled(groups.runtime, turn.agent)
          ? []
          : [[turn.operationId, groupBotAgentDisabledError(turn.agent)] as const]
      )
    )
    const storedTurns = turns.map((turn) => {
      const refusal = disabledTurns.get(turn.operationId)
      return refusal ? { ...turn, error: refusal.message, failure: refusal.data.botFailure } : turn
    })
    for (const operationId of disabledTurns.keys()) {
      contexts.delete(operationId)
    }
    const stored = groups.store.append(
      {
        id: input.messageId,
        groupId: group.id,
        ...(input.threadId ? { threadId: input.threadId } : {}),
        author: { kind: 'owner' },
        text: input.text,
        ...(input.followUps ? { followUps: input.followUps } : {}),
        ...(images.length > 0 ? { images } : {}),
        ...(command ? { command } : {}),
        createdAt: Date.now(),
        turns: storedTurns,
        ...(remote ? { remoteAsks: remote.asks } : {})
      },
      contexts
    )
    if (!command) {
      takeOverHandoffs(groups, group.id, input.threadId)
    }
    groups.store.setLatest(
      group.id,
      { authorName: null, text: botGroupMessageSummary(stored), at: stored.createdAt },
      { post: stored.sequence }
    )
    groups.store.recordActivity(group.id, stored.createdAt)
    remoteBodies = remote?.bodies ?? null
    return stored
  })
  if (!message.command) {
    groupHandoffBreaker.begin(message.groupId, message.id)
    if (groups.store.get(message.groupId).autoName) {
      void import('../squad/squad-group-naming').then((naming) =>
        naming.nameGroupFromPost(groups, message)
      )
    }
  }
  // Marks its asks in flight before any reader can see the post.
  void deliverRemoteAsks(groups, message, remoteBodies)
  groups.changed(message.groupId)
  for (const turn of message.turns.filter(({ error }) => !error)) {
    void deliverTurn(groups, message, turn)
  }
  return message
}

export function assertGroupQueuedMessageAllowed(
  groups: BotGroupRuntime,
  sessionId: string,
  operationId: string,
  body?: Pick<AgentJournalMessageItem, 'typedBy' | 'command'>
): void {
  if (!isBotGroupMemberSession(sessionId)) {
    return
  }
  const found = groupOperationTurn(groups, sessionId, operationId)
  if (!found) {
    // Typed in the member's own chat, so no room post stands behind it; a command has no words to vouch for.
    const typist = body?.typedBy?.by
    const ownChat = typist === 'host' || typist === 'device' || body?.command !== undefined
    if (ownChat && groups.store.memberOf(sessionId)) {
      return
    }
    throw new BotFailureError('groupRequestUnverifiable')
  }
  try {
    assertTurnActive(groups, found.message, found.turn)
  } catch (error) {
    // A paused seat keeps its waiting card for Resume instead of failing it.
    if (error instanceof BotFailureError && error.data.botFailure.code === 'groupBotPaused') {
      throw error
    }
    recordTurnError(groups, found.message.id, operationId, error)
    groups.changed(found.message.groupId)
    throw error
  }
}

function assertTurnActive(
  groups: BotGroupRuntime,
  message: BotGroupMessage,
  turn: BotGroupTurn,
  run?: BotRunFields
): void {
  assertBotRunWanted(run)
  if (isBotGroupArchived(groups.store.get(message.groupId))) {
    throw new BotFailureError('groupArchived')
  }
  if (isGroupTurnStopped(groups, message, turn)) {
    throw new BotFailureError('groupTurnInactive')
  }
  const bot = groups.runtime.bots.list().find((bot) => bot.id === turn.botId)
  if (!bot || !groups.runtime.bots.enabled()) {
    throw new BotFailureError('groupBotUnavailable')
  }
  if (bot.paused) {
    throw new BotFailureError('groupBotPaused')
  }
  assertGroupBotAgentEnabled(groups.runtime, bot.agent)
}

/** Resolves to the sent body's fingerprint once the member's session took the turn. `run`: the
 *  automation run this post is, sent as that run like a run in any other chat. */
export const deliverTurn = withGroupMemoryAdmission(deliverAdmittedTurn)

async function deliverAdmittedTurn(
  groups: BotGroupRuntime,
  message: BotGroupMessage,
  turn: BotGroupTurn,
  run?: BotRunFields
): Promise<string | undefined> {
  const context = groups.store.pendingContext(turn.operationId)
  if (context === null || groups.deliveries.has(turn.operationId)) {
    return undefined
  }
  groups.deliveries.add(turn.operationId)
  try {
    const bot = groups.runtime.bots.list().find((candidate) => candidate.id === turn.botId)
    if (bot) {
      assertGroupBotAgentEnabled(groups.runtime, bot.agent)
    }
    const host = await requireStructuredHost(groups.runtime)
    if (await (await host.journalReads(turn.sessionId)).operationSent(turn.operationId)) {
      return undefined
    }
    const beforeRun = () => assertTurnActive(groups, message, turn, run)
    beforeRun()
    // A hand-off serves the person's post it continues, whose words and images it carries.
    const original =
      (message.mentioned && message.rootRequestId && groups.store.message(message.rootRequestId)) ||
      message
    const group = groups.store.get(message.groupId)
    const room = groups.store.room(message.groupId, message.threadId)
    const projectContext = resolveBotGroupProjectScope(groups.runtime, group) ?? undefined
    const body = message.command
      ? structuredAgentSessionCompactBody(message.command.instructions)
      : botGroupTurnBody({
          message,
          original,
          botName: turn.botName,
          roomName: group.name,
          members: await readBotGroupRoster(groups, room, turn.botId),
          remoteMemberNames: group.remoteMembers?.map((member) => member.name),
          context,
          run,
          sourceUrl: group.sourceUrl,
          projectContext
        })
    const outcome = await sendGroupTurnInMode(groups, message, run, {
      kind: 'structured-session',
      host,
      sessionId: turn.sessionId,
      callerKey: `bot-group:${message.threadId ?? message.groupId}:${turn.botId}`,
      turn: {
        body,
        operationId: turn.operationId,
        expectedRuntimeFence: host.deps.store.requireWritableRecord(turn.sessionId).lease
          .runtimeFence,
        // A person's card waits for Resume after a restart or failure, which no room offers.
        ...(message.command ? {} : { personsMessage: true as const }),
        beforeRun,
        ...botRunAdmission(run, beforeRun, turn.sessionId, turn.operationId, body)
      }
    })
    if (outcome.kind === 'refused') {
      throw new Error(outcome.refusal.message)
    }
    groups.store.recordActivity(message.groupId, Date.now())
    return agentSessionSendBodyFingerprint(turn.sessionId, body)
  } catch (error) {
    recordTurnError(groups, message.id, turn.operationId, error)
    return undefined
  } finally {
    groups.store.delivered([turn.operationId])
    groups.deliveries.delete(turn.operationId)
    groups.memoryQueue.touch(message.groupId)
    groups.changed(message.groupId)
  }
}

/** At startup: a crash between reservation and native admission replays the same operation,
 *  never a fresh turn. */
export function resumePendingGroupDeliveries(groups: BotGroupRuntime): void {
  if (groups.runtime.bots.enabled()) {
    for (const { message, turn } of groups.store.pending()) {
      void deliverTurn(groups, message, turn)
    }
  }
}
