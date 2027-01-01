// Where a question a chat still shows stands now, from its item's newest read.
import { botItemHostWaitingAsk, botItemQuestionPairing } from './bot-item-question-answers'
import { parseBotItemEventId, type BotItem, type BotItemEvent } from './bot-items'

/** `ended`: the bot asked something else or moved on, so this one needs no answer. */
export type BotItemAskState = 'waiting' | 'answered' | 'ended' | 'done' | 'canceled'

export type BotItemAskRead = {
  item: Pick<BotItem, 'status' | 'question' | 'waitingAsk'>
  events: readonly BotItemEvent[]
}

function leftNeedsYou(event: BotItemEvent): boolean {
  return event.kind === 'status' && event.data.from === 'needs_you' && event.data.to !== 'needs_you'
}

/** How the move out of Needs you after a prose ask (or the latest one, with no ask named) ended it. */
function proseState(
  item: BotItemAskRead['item'],
  events: readonly BotItemEvent[],
  askId: string | undefined
): BotItemAskState {
  if (!askId) {
    if (item.status === 'needs_you') {
      return 'waiting'
    }
    return events.findLast(leftNeedsYou)?.data.cause === 'answer' ? 'answered' : 'ended'
  }
  const asked = parseBotItemEventId(askId) ?? 0
  const left = events.find(
    (event) => (parseBotItemEventId(event.id) ?? 0) > asked && leftNeedsYou(event)
  )
  if (left) {
    return left.data.cause === 'answer' ? 'answered' : 'ended'
  }
  if (item.status === 'needs_you') {
    const newer = (parseBotItemEventId(item.question?.eventId ?? '') ?? 0) > asked
    return newer ? 'ended' : 'waiting'
  }
  return 'ended'
}

/** `read` null: nothing was read, which never counts as answered. `askId`: the asking comment's
 *  event id, absent from older notes. */
export function botItemAskState(
  read: BotItemAskRead | null,
  askId: string | undefined
): BotItemAskState {
  if (!read) {
    return 'waiting'
  }
  const { item, events } = read
  if (item.status === 'done' || item.status === 'canceled') {
    return item.status
  }
  if (askId) {
    if (botItemHostWaitingAsk(item) === askId) {
      return 'waiting'
    }
    // The ask is on a page not read yet: don't guess.
    if (!events.some((event) => event.id === askId)) {
      return 'waiting'
    }
    const entry = botItemQuestionPairing(item, events).questions.get(askId)
    if (entry) {
      if (entry.waiting) {
        return 'waiting'
      }
      return entry.ended === 'skipped' || !entry.answers.includes(null) ? 'answered' : 'ended'
    }
  }
  return proseState(item, events, askId)
}

/** Whether the pages read so far stop short of the ask, so an earlier one is needed. */
export function botItemAskNeedsEarlier(
  events: readonly BotItemEvent[],
  askId: string | undefined
): boolean {
  return askId !== undefined && !events.some((event) => event.id === askId)
}
