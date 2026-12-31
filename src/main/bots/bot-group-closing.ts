// A room's work can end without a word to its owner: the last to-do is closed by a turn that had
// nothing to say, such as one woken by the owner's answer. Its lead is then asked for the result.
import { setTimeout as sleep } from 'node:timers/promises'
import { BOT_ITEM_OPEN_STATUSES } from '../../shared/bots/bot-items'
import type { BotGroup, BotGroupMessage, BotGroupTurn } from '../../shared/bots/bot-group'
import { squadGroupReplier } from '../../shared/bots/squad-group-roles'
import { runKeyedSerializedOperation } from '../../shared/concurrency/keyed-serialized-operations'
import { isBotGroupArchived } from './bot-group-cleanup-state'
import { openHandoffHold } from './bot-group-handoff-hold'
import { isBotAgentEnabled } from './bot-group-agent-enabled'
import { deliverWoken, reserveHandoffTurns } from './bot-group-handoff-wake'
import type { BotGroupRuntime } from './bot-group-runtime'

/** Mail between members lands within this, and starts a turn that may say it. */
const SETTLE_MS = 5_000

const isOver = (turn: BotGroupTurn): boolean =>
  turn.reply !== undefined || turn.error !== undefined || turn.revoked === true

/** When the room's last to-do closed; null while one is open or none closed. */
async function allClosedAt(groups: BotGroupRuntime, room: BotGroup): Promise<number | null> {
  const store = groups.runtime.botItems.store()
  const chatIds = room.members.map((member) => member.sessionId)
  const closed = await Promise.all(
    room.members.map(async ({ botId }) => {
      const open = await store.list({ botId, chatIds, statuses: BOT_ITEM_OPEN_STATUSES, limit: 1 })
      if (open.items.length > 0) {
        return Infinity
      }
      const done = await store.list({ botId, chatIds, statuses: ['done', 'canceled'], limit: 5 })
      return Math.max(0, ...done.items.map((item) => item.closedAt ?? 0))
    })
  )
  const last = Math.max(0, ...closed)
  return last > 0 && last < Infinity ? last : null
}

/** The owner's newest post here, once every turn since it is over. */
function finishedRequest(groups: BotGroupRuntime, groupId: string): BotGroupMessage | null {
  const page = groups.store.roomMessages(groupId, undefined)
  const post = page.findLast((message) => message.author.kind === 'owner' && !message.command)
  return post &&
    page.every((message) => message.sequence < post.sequence || message.turns.every(isOver))
    ? post
    : null
}

/** Wakes the lead once for each time the room's to-dos all closed with nothing said since. */
export async function askForClosing(groups: BotGroupRuntime, groupId: string): Promise<void> {
  if (!finishedRequest(groups, groupId)) {
    return
  }
  await sleep(SETTLE_MS, undefined, { ref: false })
  const line = await runKeyedSerializedOperation(groups.queues, groupId, async () => {
    const room = groups.store.room(groupId, undefined)
    if (isBotGroupArchived(room)) {
      return null
    }
    const post = finishedRequest(groups, groupId)
    if (!post || openHandoffHold(groups, groups.store.get(groupId))) {
      return null
    }
    const closedAt = await allClosedAt(groups, room)
    // Only the sidebar's listing holds the room's newest post.
    const said = groups.store.listing().find((group) => group.id === groupId)?.latest?.at ?? 0
    if (closedAt === null || closedAt < post.createdAt || said > closedAt) {
      return null
    }
    const id = `closing:${post.id}:${closedAt}`
    const lead = squadGroupReplier(
      groups.runtime.bots
        .list()
        .filter(
          (bot) =>
            !bot.paused &&
            isBotAgentEnabled(groups.runtime, bot.agent) &&
            room.members.some(
              (member) =>
                member.botId === bot.id && (member.stoppedThroughSequence ?? 0) < post.sequence
            )
        )
    )
    if (!lead || groups.store.message(id)) {
      return null
    }
    const { turns, contexts } = await reserveHandoffTurns(
      groups,
      { groupId, rootRequestId: post.id },
      [lead.id]
    )
    return groups.store.append(
      {
        groupId,
        rootRequestId: post.id,
        rootSequence: post.sequence,
        id,
        author: { kind: 'bot', id: lead.id, name: lead.name },
        text: `${lead.name} sums up`,
        createdAt: Date.now(),
        closing: true,
        turns
      },
      contexts
    )
  })
  if (line) {
    groups.changed(groupId)
    deliverWoken(groups, [line])
  }
}
