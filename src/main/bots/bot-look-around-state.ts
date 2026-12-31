// What each bot's host keeps of its background runs. Bots no longer look around; the looks of those
// that did stay known here, so their chats keep out of the bot's lists and can still only read.
import type { BotTidyUpState } from './bot-memory-tidy-up'

export {
  ASLEEP_RETRY_AFTER_MS,
  backgroundRunSessionIds,
  slotTaken,
  withBackgroundRun,
  withoutBackgroundRun,
  type BackgroundRuns,
  type LookAroundRun
} from './bot-background-run-history'
import type { BackgroundRuns } from './bot-background-run-history'

export type BotLookState = BackgroundRuns & {
  tidyUp?: BotTidyUpState
  /** Its one-off questions to the agent, answered without tools; never trimmed, as `pastSessionIds`. */
  replyOnlySessionIds?: string[]
}

export const EMPTY_BOT_LOOK: BotLookState = { runs: [] }
