// Which group request a mail to a member continues, decided once for delivery and admission.
import {
  botGroupLatestOperation,
  type BotGroupMember,
  type BotGroupTurn
} from '../../shared/bots/bot-group'
import type { JournalSqlReads } from '../native-chat/agent-session-journal/journal-sql-reads'
import { BotGroupPeerScopeSchema, type BotGroupPeerScope } from '../../shared/bots/bot-group-schema'
import { BOT_ITEM_MAIL_SENDER } from '../../shared/bots/bot-item-mail-sender'
import type { MessageRow } from '../runtime/orchestration/db/orchestration-records'
import { readMessageSenderDispatch } from '../runtime/orchestration/db/messages/message-sender-dispatch'
import type { BotGroupRuntime } from './bot-group-runtime'
import { lineageAncestors } from './bot-item-dispatch-facts'

/** The group request a message's turns serve: its own, or the human post it continues. */
export const rootOf = (message: {
  id: string
  sequence: number
  rootRequestId?: string
  rootSequence?: number
}) => ({
  rootRequestId: message.rootRequestId ?? message.id,
  rootSequence: message.rootSequence ?? message.sequence
})

/** Mail that starts a request of its own: a change to the member's items, or a worker's report or
 *  another computer's reply that lands after the request it served was stopped, which the bot's own
 *  chat reads too. */
export type OwnRequestMail = 'items' | 'reports'

/** Own-request mail's root before its line is saved: after every earlier request. */
const ownRequestRoot = (
  groupId: string,
  member: BotGroupMember,
  kind: OwnRequestMail
): BotGroupPeerScope => ({
  id: groupId,
  rootRequestId: `${kind}:${member.sessionId}`,
  rootSequence: Number.MAX_SAFE_INTEGER,
  sourceSessionId: member.sessionId,
  targetSessionId: member.sessionId
})

/** Which own request a root is, or null for mail continuing a room request. */
export function ownRequestMail(
  root: Pick<BotGroupPeerScope, 'rootRequestId'>,
  member: BotGroupMember
): OwnRequestMail | null {
  return (
    (['items', 'reports'] as const).find(
      (kind) => root.rootRequestId === `${kind}:${member.sessionId}`
    ) ?? null
  )
}

/** Own-request mail already on a line whose turn hasn't run is that line's request, which a later
 *  Stop ends; otherwise it is a new request after the Stop. */
function ownRequest(
  groups: BotGroupRuntime,
  groupId: string,
  member: BotGroupMember,
  mailId: string,
  kind: OwnRequestMail
): BotGroupPeerScope {
  const root = ownRequestRoot(groupId, member, kind)
  const line = mailLine(groups, member, mailId)
  return line && !mailTurnRan(line.turns[0]) ? { ...root, rootSequence: line.sequence } : root
}

/** The room request owned by `member` that ran `operationId`, or a follow-up request after Stop. */
function operationRoot(
  groups: BotGroupRuntime,
  groupId: string,
  member: BotGroupMember,
  mailId: string,
  operationId: string | null
): BotGroupPeerScope | null {
  const message = operationId ? groups.store.operationMessage(operationId) : null
  const owned = message?.turns.some(
    (turn) => turn.operationId === operationId && turn.sessionId === member.sessionId
  )
  if (!message || !owned) {
    return null
  }
  const root = rootOf(message)
  // Stop ends the turn, not the workers or paired-host asks it started: their later replies wake the member.
  return root.rootSequence <= (member.stoppedThroughSequence ?? 0)
    ? ownRequest(groups, groupId, member, mailId, 'reports')
    : {
        id: message.groupId,
        ...root,
        sourceSessionId: member.sessionId,
        targetSessionId: member.sessionId
      }
}

/** The group request a mail to this member continues: a member's peer request, a reply to a
 *  cross-machine ask this member sent, a report from a worker one of this member's turns started,
 *  or a new request (a change to its items, or a late reply/report after Stop). */
export function mailRoot(
  groups: BotGroupRuntime,
  groupId: string,
  member: BotGroupMember,
  mail: Pick<MessageRow, 'id' | 'thread_id' | 'from_handle' | 'reply_to'>
): BotGroupPeerScope | null {
  if (mail.from_handle === BOT_ITEM_MAIL_SENDER) {
    return ownRequest(groups, groupId, member, mail.id, 'items')
  }
  const db = groups.runtime.getOrchestrationDb()
  const request =
    db.getBotRequest(mail.id) ?? (mail.thread_id ? db.getBotRequest(mail.thread_id) : undefined)
  if (request) {
    const parsed: unknown = JSON.parse(request.record)
    const scope = BotGroupPeerScopeSchema.safeParse(
      typeof parsed === 'object' && parsed !== null && 'group' in parsed ? parsed.group : null
    )
    return scope.success ? scope.data : null
  }
  return operationRoot(groups, groupId, member, mail.id, mailOperation(groups, mail))
}

/** The room turn a mail follows up: the one whose cross-machine ask it answers, or that started
 *  the worker reporting. */
export function mailOperation(
  groups: BotGroupRuntime,
  mail: Pick<MessageRow, 'id' | 'thread_id' | 'from_handle' | 'reply_to'>
): string | null {
  const db = groups.runtime.getOrchestrationDb()
  const peerOperationId = peerAskTurn(groups, mail)
  if (peerOperationId) {
    return peerOperationId
  }
  // A worker's final report settles its Dispatch as it lands, so its recorded sender comes first.
  const dispatch =
    readMessageSenderDispatch(db, mail.id)?.dispatchId ??
    (mail.from_handle.startsWith('dispatch:')
      ? mail.from_handle.slice('dispatch:'.length)
      : db.getActiveDispatchForIdentity(mail.from_handle)?.id)
  // A follow-up is a new Dispatch: it serves the operation its newest bound ancestor started for.
  const operationId = dispatch
    ? (lineageAncestors(db, dispatch)
        .map((id) => groups.store.workerOperation(id))
        .find((id) => id !== null) ?? null)
    : null
  if (!operationId) {
    warnUnboundWorkerMail(mail.id, dispatch)
  }
  return operationId
}

/** The room turn whose cross-machine ask a mail answers: its reply, or the unpair notice on its
 *  thread. Such mail follows the turn that asked. */
export function peerAskTurn(
  groups: BotGroupRuntime,
  mail: Pick<MessageRow, 'thread_id' | 'reply_to'>
): string | null {
  return (
    (mail.reply_to ? groups.store.peerMailOperation(mail.reply_to) : null) ??
    (mail.thread_id ? groups.store.peerMailOperation(mail.thread_id) : null)
  )
}

const warnedUnboundMail = new Set<string>()

/** Held worker mail would otherwise wait silently; say so once per mail. */
function warnUnboundWorkerMail(mailId: string, dispatchId: string | undefined): void {
  // Past the cap, stay quiet rather than re-warn a backlog on every pass.
  if (warnedUnboundMail.has(mailId) || warnedUnboundMail.size >= 1000) {
    return
  }
  warnedUnboundMail.add(mailId)
  console.warn(
    `[bot-groups] holding worker mail ${mailId}: Dispatch ${dispatchId ?? '(none)'} serves no room request`
  )
}

/** Whether a mail line's turn ran, by what the line itself saved: its reply, or its retirement. */
export function mailTurnRan(turn: BotGroupTurn | undefined): boolean {
  return (
    turn === undefined ||
    turn.reply !== undefined ||
    turn.revoked === true ||
    turn.frozenItems !== undefined
  )
}

/** For a turn no send opened (a background task's end woke the member), the operation of the
 *  newest earlier turn any send opened, room or not (the caller's ownership check rejects the
 *  rest), widening the read over the newest turns until one did. */
export async function wokenTurnOperation(
  reads: Pick<JournalSqlReads, 'operationWindow'>,
  turnItemId: string
): Promise<string | null> {
  for (let newestTurns = 8; ; newestTurns *= 4) {
    const { snapshot, complete } = await reads.operationWindow({
      latestTurns: newestTurns,
      turnShape: true
    })
    const operationId = botGroupLatestOperation(snapshot, turnItemId)
    if (operationId || complete || !snapshot.items.some((item) => item.itemId === turnItemId)) {
      return operationId
    }
  }
}

export async function recordGroupWorker(
  groups: BotGroupRuntime,
  operation: Promise<string | null>,
  dispatchId: string
): Promise<void> {
  const operationId = await operation
  if (operationId) {
    groups.store.bindWorker(dispatchId, operationId)
    groups.changed()
    // A report the worker sent before this record existed was held back; offer it again.
    const sessionId = groups.store
      .operationMessage(operationId)
      ?.turns.find((turn) => turn.operationId === operationId)?.sessionId
    if (sessionId) {
      groups.runtime.notifyMessageArrived(`orca_session_id:${sessionId}`, 'message')
    }
  }
}

/** The newest line a member's mail turn took `mailId` on: its id is `mail:<sessionId>:<ids>[#n]`. */
function mailLine(groups: BotGroupRuntime, member: BotGroupMember, mailId: string) {
  return groups.store.mailLine(member.sessionId, mailId)
}
