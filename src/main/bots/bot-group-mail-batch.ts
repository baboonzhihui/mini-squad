import type { MessageRow } from '../runtime/orchestration/db/orchestration-records'
import type { BotGroupPeerScope } from '../../shared/bots/bot-group-schema'
import type { BotGroupRuntime } from './bot-group-runtime'
import { isBotGroupArchived } from './bot-group-cleanup-state'
import { mailRoot } from './bot-group-mail-root'
import { rootActive, reserveGroupMailLine } from './bot-group-peer-requests'
import { groupMailMustWait } from './bot-group-memory-mail'

/** Narrows a member's mail to the earliest active group request, so one notice never mixes
 *  requests. Mail of a stopped or retired request comes back as ended, for the caller to retire;
 *  a worker report that arrived before its worker was recorded is neither, and waits for it. */
export function narrowGroupMailBatch<
  T extends Pick<MessageRow, 'id' | 'thread_id' | 'from_handle' | 'reply_to'>
>(
  groups: BotGroupRuntime,
  sessionId: string,
  messages: T[]
): { messages: T[]; ended: string[]; held?: string[] } {
  const found = groups.store.memberOf(sessionId)
  if (!found) {
    return { messages, ended: [] }
  }
  if (isBotGroupArchived(found.group)) {
    return { messages: [], ended: messages.map((mail) => mail.id) }
  }
  const live: { mail: T; root: BotGroupPeerScope }[] = []
  const ended: string[] = []
  const held: string[] = []
  for (const mail of messages) {
    const root = mailRoot(groups, found.group.id, found.member, mail)
    if (root && rootActive(found.group, found.member, root)) {
      const row = groups.runtime.getOrchestrationDb().getMessageById(mail.id)
      if (
        row &&
        groupMailMustWait(groups, row, found.group.id, sessionId, (operationId) =>
          reserveGroupMailLine(groups, found, operationId, [row], root)
        )
      ) {
        held.push(mail.id)
        continue
      }
      live.push({ mail, root })
    } else if (root) {
      ended.push(mail.id)
    }
  }
  const earliest = live.toSorted(
    (left, right) => left.root.rootSequence - right.root.rootSequence
  )[0]
  const eligible = live.filter(({ root }) => root.rootRequestId === earliest?.root.rootRequestId)
  const first = eligible[0]
  const standalone = first && groups.store.mailLine(sessionId, first.mail.id)
  return {
    messages: (standalone
      ? eligible.slice(0, 1)
      : eligible.filter(({ mail }) => !groups.store.mailLine(sessionId, mail.id))
    ).map(({ mail }) => mail),
    ended,
    ...(held.length ? { held } : {})
  }
}
