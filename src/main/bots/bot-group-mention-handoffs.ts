// A member's reply that names other members as @Name wakes them under the same person's post.
import type { BotGroupMessage, BotGroupTurn } from '../../shared/bots/bot-group'
import { startsBotGroupRequest } from '../../shared/bots/bot-group-schema'
import { runKeyedSerializedOperation } from '../../shared/concurrency/keyed-serialized-operations'
import { mintAgentSessionOperationId } from '../runtime/orchestration/mailbox/structured-pointer/structured-pointer-operation-id'
import { BotFailureError } from '../../shared/bots/bot-failure-copy'
import { isBotGroupArchived } from './bot-group-cleanup-state'
import { groupBotAgentDisabledError, isBotAgentEnabled } from './bot-group-agent-enabled'
import { groupHandoffBreaker } from './bot-group-handoff-breaker'
import { holdHandoffs } from './bot-group-handoff-hold'
import { deliverWoken, reserveHandoff, type GroupMemberReply } from './bot-group-handoff-wake'
import { botGroupHandoffTargets } from './bot-group-reply-prose'
import type { BotGroupRuntime } from './bot-group-runtime'

/** Wakes each member `reply` names, on a line of its own under the post `message` serves; mail
 *  turns (peer replies, worker reports) follow mentions too, and a person's Stop ends the chain. */
export async function handOffGroupMentions(
  groups: BotGroupRuntime,
  message: BotGroupMessage,
  turn: BotGroupTurn,
  reply: GroupMemberReply
): Promise<void> {
  const rootRequestId = message.rootRequestId ?? message.id
  const rootSequence = message.rootSequence ?? message.sequence
  const { groupId, threadId } = message
  const handed = await runKeyedSerializedOperation(groups.queues, groupId, async () => {
    // A turn's hand-offs are reserved once; a replayed end finds them marked and wakes no one.
    const speaking = groups.store
      .message(message.id)
      ?.turns.find((candidate) => candidate.operationId === turn.operationId)
    const root = groups.store.message(rootRequestId)
    if (!speaking || speaking.handedOff || !root || !startsBotGroupRequest(root)) {
      return null
    }
    const room = groups.store.room(groupId, threadId)
    if (isBotGroupArchived(room)) {
      return null
    }
    // A person's Stop after the post holds every member; the speaker must be the same member session.
    const active = (botId: string, sessionId?: string) =>
      room.members.some(
        (member) =>
          member.botId === botId &&
          (sessionId === undefined || member.sessionId === sessionId) &&
          (member.stoppedThroughSequence ?? 0) < rootSequence
      )
    // A member this turn already mailed (a peer request, or its answer to the requester) wakes on
    // that mail, so naming it too would start a second turn.
    const mailed = new Set(speaking.mailed)
    const requester = groups.store.message(message.id)?.requester
    if (speaking.answer !== undefined && requester) {
      mailed.add(requester.id)
    }
    const bots = groups.runtime.bots.list()
    const botById = new Map(bots.map((bot) => [bot.id, bot]))
    const mentioned = active(turn.botId, turn.sessionId)
      ? await botGroupHandoffTargets(reply.full, room, bots, turn.botId)
      : []
    const unmailed = mentioned.filter(({ id }) => active(id) && !mailed.has(id))
    const pausedNamed = unmailed.filter(({ id }) => botById.get(id)?.paused === true)
    const named = unmailed.filter(({ id }) => {
      const bot = botById.get(id)
      return bot !== undefined && !bot.paused
    })
    const enabledNamed = named.filter(({ id }) => {
      const bot = botById.get(id)
      return bot !== undefined && isBotAgentEnabled(groups.runtime, bot.agent)
    })
    const disabledNamed = named.filter(({ id }) => {
      const bot = botById.get(id)
      return bot !== undefined && !isBotAgentEnabled(groups.runtime, bot.agent)
    })
    const held = { botIds: new Array<string>(), hopCount: 0, repeated: false }
    const allowed = enabledNamed.filter(({ id }) => {
      const decision = groupHandoffBreaker.recordAndCheck(
        groupId,
        rootRequestId,
        turn.botId,
        id,
        reply.full
      )
      if (!decision.allowed) {
        held.botIds.push(id)
        held.hopCount = decision.hopCount
        held.repeated ||= decision.reason === 'ping_pong_loop_detected'
      }
      return decision.allowed
    })
    // Loaded only for a chain that stops: the manager's side reads the rooms itself.
    const arbitration = held.botIds.length > 0 ? await import('../squad/squad-arbitration') : null
    const commit = await reserveHandoff(groups, message, turn, reply, allowed)
    const saved: { woken: BotGroupMessage[]; judging: BotGroupMessage | null } = {
      woken: [],
      judging: null
    }
    // Saved even when it wakes no one: a replay after a named member resumes or joins still wakes
    // none. What the cap holds back lands with it, so a crash can't lose it.
    groups.store.transaction(() => {
      saved.woken = commit()
      const wokenIds = new Set(saved.woken.flatMap((line) => line.turns.map((item) => item.botId)))
      const skippedNamed = allowed.filter(({ id }) => !wokenIds.has(id))
      const noticeEntries = [
        ...disabledNamed.map(({ id }) => ({
          id,
          refusal: groupBotAgentDisabledError(botById.get(id)!.agent)
        })),
        ...pausedNamed.map(({ id }) => ({
          id,
          refusal: new BotFailureError('groupBotPausedNotStarted')
        })),
        ...skippedNamed.map(({ id }) => ({
          id,
          refusal: new BotFailureError('groupTurnInactive')
        }))
      ]
      if (noticeEntries.length > 0) {
        const notedIds = [...disabledNamed, ...pausedNamed].map(({ id }) => id)
        if (notedIds.length > 0) {
          const source = groups.store.message(message.id)
          if (source) {
            groups.store.update({
              ...source,
              turns: source.turns.map((item) =>
                item.operationId === turn.operationId
                  ? { ...item, handedOff: [...(item.handedOff ?? []), ...notedIds] }
                  : item
              )
            })
          }
        }
        for (const { id, refusal } of noticeEntries) {
          const bot = botById.get(id)
          const member = room.members.find((candidate) => candidate.botId === id)
          if (!bot || !member) {
            continue
          }
          groups.store.append({
            groupId,
            ...(threadId ? { threadId } : {}),
            rootRequestId,
            rootSequence,
            id: `handoff:${turn.operationId}:${bot.id}`,
            author: { kind: 'bot' as const, id: turn.botId, name: turn.botName },
            text: `${turn.botName} asked ${bot.name}`,
            createdAt: Date.now(),
            requester: { id: turn.botId, name: turn.botName },
            mentioned: true,
            turns: [
              {
                operationId: mintAgentSessionOperationId(Date.now()),
                botId: bot.id,
                botName: bot.name,
                avatar: bot.avatar,
                ...(bot.avatarColor ? { avatarColor: bot.avatarColor } : {}),
                ...(bot.avatarOutfit ? { avatarOutfit: bot.avatarOutfit } : {}),
                agent: bot.agent,
                sessionId: member.sessionId,
                error: refusal.message,
                failure: refusal.data.botFailure
              }
            ]
          })
        }
      }
      saved.judging =
        arbitration &&
        holdHandoffs(groups, message, turn, held, arbitration.handoffManager(groups.runtime))
    })
    if (named.length > 0 || pausedNamed.length > 0) {
      groups.changed(groupId)
    }
    return { ...saved, arbitration }
  })
  if (!handed) {
    return
  }
  deliverWoken(groups, handed.woken)
  if (handed.judging) {
    void handed.arbitration?.arbitrateHandoffs(groups, handed.judging)
  }
}

/** Records that a member's turn sent a peer request to `botId`; a send from no room turn has none. */
export function noteGroupTurnMailed(
  groups: BotGroupRuntime,
  operationId: string | undefined,
  botId: string
): void {
  const message = operationId ? groups.store.operationMessage(operationId) : null
  if (!message) {
    return
  }
  groups.store.update({
    ...message,
    turns: message.turns.map((turn) =>
      turn.operationId === operationId && !turn.mailed?.includes(botId)
        ? { ...turn, mailed: [...(turn.mailed ?? []), botId] }
        : turn
    )
  })
}

/** Leaves one visible room notice when retrying a pending reply's hand-off still fails; the raw
 *  error goes to logs only. */
export function recordFailedHandoffRetry(
  groups: BotGroupRuntime,
  message: BotGroupMessage,
  turn: BotGroupTurn,
  error: unknown
): void {
  console.warn('[bot-groups] could not retry a group hand-off', turn.operationId, error)
  const noticeId = `handoff-failed:${turn.operationId}`
  if (groups.store.message(noticeId)) {
    return
  }
  const refusal = new BotFailureError('groupHandoffRetrying')
  const { groupId, threadId } = message
  groups.store.append({
    groupId,
    ...(threadId ? { threadId } : {}),
    rootRequestId: message.rootRequestId ?? message.id,
    rootSequence: message.rootSequence ?? message.sequence,
    id: noticeId,
    author: { kind: 'bot', id: turn.botId, name: turn.botName },
    requester: { id: turn.botId, name: turn.botName, told: true },
    text: refusal.message,
    createdAt: Date.now(),
    turns: [
      {
        operationId: mintAgentSessionOperationId(Date.now()),
        botId: turn.botId,
        botName: turn.botName,
        avatar: turn.avatar,
        ...(turn.avatarColor ? { avatarColor: turn.avatarColor } : {}),
        ...(turn.avatarOutfit ? { avatarOutfit: turn.avatarOutfit } : {}),
        agent: turn.agent,
        sessionId: turn.sessionId,
        error: refusal.message,
        failure: refusal.data.botFailure
      }
    ]
  })
  groups.changed(groupId)
}

/** Hides a previous retry failure notice once the pending hand-off actually settles. */
export function clearFailedHandoffRetry(
  groups: BotGroupRuntime,
  message: BotGroupMessage,
  turn: BotGroupTurn
): void {
  const noticeId = `handoff-failed:${turn.operationId}`
  const notice = groups.store.message(noticeId)
  const existing = notice?.turns[0]
  if (!notice || !existing || existing.failure === undefined) {
    return
  }
  const at = Date.now()
  const { error: _error, failure: _failure, ...clean } = existing
  groups.store.update({
    ...notice,
    text: '',
    turns: [
      {
        ...clean,
        reply: null,
        outcome: 'success',
        frozenItems: [
          {
            itemId: `${noticeId}:turn`,
            sequence: 1,
            revision: 1,
            observedAt: at,
            body: {
              kind: 'turn',
              turnId: `${noticeId}:turn`,
              state: 'completed',
              outcome: 'success',
              userItemId: `${noticeId}:prompt`,
              startedAt: at,
              completedAt: at
            }
          },
          {
            itemId: `${noticeId}:reply`,
            sequence: 2,
            revision: 1,
            observedAt: at,
            turnScope: { kind: 'turn', turnItemId: `${noticeId}:turn` },
            body: {
              kind: 'message',
              role: 'assistant',
              blocks: [{ type: 'text', text: 'NO_REPLY' }]
            }
          }
        ]
      }
    ]
  })
  groups.changed(message.groupId)
}
