// A session owner's say over its mail (group rooms): what one pass carries, and cards it no longer wants.

import type { MessageRow } from './db/orchestration-records'
import type { OrchestrationDb } from './db/orchestration-db'
import { selectOrchestrationPointerBatch } from './mailbox/terminal-pointer/mailbox-pointer-eligibility'
import type { StructuredMailboxPointerHost } from './mailbox/structured-pointer/structured-mailbox-pointer-host-contract'
import type { QueuedMessageOwed } from '../../native-chat/agent-session-journal/queued-messages/queued-message-consume-error'

type Owner = Pick<StructuredMailboxPointerHost, 'narrowBatch' | 'mailHeld'>
type Selection = Omit<Parameters<typeof selectOrchestrationPointerBatch>[0], 'waiters'> & {
  sessionId: string
  offerable: (message: MessageRow) => boolean
}

/** The next mail a pass may offer `sessionId`, narrowed by its owner. Mail the owner ended is
 *  stamped delivered, and selection looks past it, so the pass sees only mail it can carry. */
export function selectOwnedMail(
  deps: {
    host: Owner
    getMessageWaiters: (
      handle: string
    ) => Parameters<typeof selectOrchestrationPointerBatch>[0]['waiters']
  },
  { sessionId, offerable, ...selection }: Selection
): MessageRow[] {
  if (deps.host.mailHeld?.(sessionId)) {
    return []
  }
  const waiters = deps.getMessageWaiters(selection.mailboxHandle)
  const excluded = new Set<string>()
  for (;;) {
    const page = selectOrchestrationPointerBatch({
      ...selection,
      waiters,
      excludeIds: [...excluded]
    }).messages
    const selected = page.filter(offerable)
    const narrowed = deps.host.narrowBatch?.(sessionId, selected) ?? {
      messages: selected,
      ended: []
    }
    if (narrowed.ended.length > 0) {
      selection.db.markAsDelivered(narrowed.ended, selection.mailboxHandle)
    }
    if (
      narrowed.messages.length > 0 ||
      page.length === 0 ||
      (narrowed.ended.length === 0 && !narrowed.held?.length)
    ) {
      return narrowed.messages
    }
    page.forEach(({ id }) => excluded.add(id))
  }
}

/** A waiting card the owner would no longer carry (a stopped group request's mail) is stale, so the
 *  queue withdraws it by the same test a pass retires uncarded mail with, not failing it at handover.
 *  One the owner holds stays in place, unavailable, until its owner takes mail again. */
export function ownerAdjustedOwed(
  owed: QueuedMessageOwed,
  { narrowBatch: narrow, mailHeld }: Owner,
  sessionId: string,
  messageIds: readonly string[],
  db: OrchestrationDb | null
): QueuedMessageOwed {
  if (owed !== 'owed' || messageIds.length === 0) {
    return owed
  }
  if (mailHeld?.(sessionId)) {
    return 'unavailable'
  }
  if (!narrow || !db) {
    return owed
  }
  const rows = messageIds.flatMap((messageId) => db.getMessageById(messageId) ?? [])
  const narrowed = rows.length > 0 ? narrow(sessionId, rows) : undefined
  if (narrowed?.ended.length === rows.length) {
    return 'stale'
  }
  return narrowed?.held?.length ? 'unavailable' : owed
}
