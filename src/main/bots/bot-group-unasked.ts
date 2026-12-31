// A question to the owner that a member only wrote in its message scrolls away unanswered. The member
// is asked once to put it to them as a real question, which stays above the message box.
import type { BotGroupMessage, BotGroupTurn } from '../../shared/bots/bot-group'
import { runKeyedSerializedOperation } from '../../shared/concurrency/keyed-serialized-operations'
import { splitSquadHandoff } from '../../shared/squad/handoff-protocol'
import { isBotGroupArchived } from './bot-group-cleanup-state'
import { deliverWoken, reserveHandoffTurns } from './bot-group-handoff-wake'
import { isBotAgentEnabled } from './bot-group-agent-enabled'
import { withoutMarkdownCode } from './bot-group-reply-prose'
import type { BotGroupRuntime } from './bot-group-runtime'

const QUESTIONS_MAX = 600

// A sentence up to its question mark; one closed by a quotation mark is somebody else's words, and a
// `?` inside a link has more link after it.
const QUESTION = /[^。！!？?\n]*(?:？|\?(?=[\s)）*_]|$))(?![”’」』"'])/gu

/** What `reply` asks its owner; '' when nothing. Words to another member (`@Name`), code, quotes and
 *  the hand-off block are not for the owner. */
export async function questionsToOwner(reply: string): Promise<string> {
  const words = await withoutMarkdownCode(splitSquadHandoff(reply)?.rest ?? reply)
  return (words.match(QUESTION) ?? [])
    .map((sentence) => sentence.trim().replace(/^(?:#{1,6}|[-*+]|\d+[.)])\s+/, ''))
    .filter((sentence) => /\p{L}/u.test(sentence) && !sentence.includes('@'))
    .join('\n')
    .slice(0, QUESTIONS_MAX)
}

/** Wakes the member whose finished `reply` asked its owner in words alone; at most once a turn. */
export async function askWhatWasOnlyWritten(
  groups: BotGroupRuntime,
  message: BotGroupMessage,
  turn: BotGroupTurn,
  reply: string
): Promise<void> {
  // A peer's mail is answered to that peer.
  const toPeer = message.requester !== undefined && !message.mentioned
  const asking = message.asking || message.threadId || toPeer ? '' : await questionsToOwner(reply)
  if (!asking) {
    return
  }
  const { groupId } = message
  const rootRequestId = message.rootRequestId ?? message.id
  const rootSequence = message.rootSequence ?? message.sequence
  const line = await runKeyedSerializedOperation(groups.queues, groupId, async () => {
    const id = `asking:${turn.operationId}`
    const room = groups.store.room(groupId, undefined)
    if (isBotGroupArchived(room)) {
      return null
    }
    const member = room.members.find(({ sessionId }) => sessionId === turn.sessionId)
    const bot = groups.runtime.bots.list().find((candidate) => candidate.id === turn.botId)
    const ownerSpoke = groups.store
      .roomMessages(groupId, undefined)
      .some(
        ({ author, command, sequence }) =>
          author.kind === 'owner' && !command && sequence > message.sequence
      )
    if (
      !member ||
      (member.stoppedThroughSequence ?? 0) >= rootSequence ||
      !bot ||
      bot.paused ||
      !isBotAgentEnabled(groups.runtime, bot.agent) ||
      ownerSpoke ||
      groups.store.message(id)
    ) {
      return null
    }
    const waiting = await groups.runtime.botItems.store().list({
      botId: turn.botId,
      chatIds: [turn.sessionId],
      statuses: ['needs_you'],
      limit: 20
    })
    if (waiting.items.some((item) => item.lastActivityAt >= message.createdAt)) {
      return null
    }
    const { turns, contexts } = await reserveHandoffTurns(groups, { groupId, rootRequestId }, [
      turn.botId
    ])
    return groups.store.append(
      {
        groupId,
        rootRequestId,
        rootSequence,
        id,
        author: { kind: 'bot', id: turn.botId, name: turn.botName },
        text: `${turn.botName} puts its question to the owner`,
        createdAt: Date.now(),
        asking,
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
