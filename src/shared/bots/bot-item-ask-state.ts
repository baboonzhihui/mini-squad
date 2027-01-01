// Where a question a chat still shows stands now, from its item's newest read.
import { botChangeConcerns, type BotChangeScope } from './bot-change-scope'
import { botItemHostWaitingAsk, botItemQuestionPairing } from './bot-item-question-answers'
import { botItemsNoticeParts } from './bot-items-notice-parts'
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

/** For an answered ask the owner sent with questions skipped: how many they did answer. */
export function botItemAskPartAnswered(
  read: BotItemAskRead | null,
  askId: string | undefined
): { count: number; total: number } | null {
  if (!read || !askId) {
    return null
  }
  const answers = botItemQuestionPairing(read.item, read.events).questions.get(askId)?.answers
  const count = answers?.filter(Boolean).length ?? 0
  return answers && count < answers.length ? { count, total: answers.length } : null
}

/** Reads the item's newest page, then earlier ones until every ask a row shows is loaded. */
export async function readBotItemThroughAsks(
  readPage: (before?: string) => Promise<BotItemAskRead & { earlierCursor?: string }>,
  asks: ReadonlySet<string>
): Promise<BotItemAskRead> {
  const page = await readPage()
  const { item } = page
  let { events, earlierCursor } = page
  // A closed item says its own state, whatever is loaded.
  const closed = item.status === 'done' || item.status === 'canceled'
  const missing = (ask: string) => !events.some((event) => event.id === ask)
  while (!closed && earlierCursor && [...asks].some(missing)) {
    const earlier = await readPage(earlierCursor)
    events = [...earlier.events, ...events]
    earlierCursor = earlier.earlierCursor
  }
  return { item, events }
}

/** Whether a `botsChanged` notice can change the item. */
export function botItemAskChangeConcerns(
  scope: BotChangeScope | undefined,
  uid: string,
  botId?: string
): boolean {
  if (botId) {
    return botItemsNoticeParts(scope, botId)?.includes(uid) ?? true
  }
  // No owner known: only a notice naming every changed bot's items can rule this one out.
  if (!botChangeConcerns(scope, { kinds: ['items'] })) {
    return false
  }
  const named = scope?.itemUids
  if (!named || !scope.botIds?.every((id) => named[id])) {
    return true
  }
  return Object.values(named).some((uids) => uids.includes(uid))
}
