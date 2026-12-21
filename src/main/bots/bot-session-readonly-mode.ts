// Which bot sessions are held read-only: look-around reads, and tidy-up replies without tools.
import type { BotLookAroundStore } from './bot-look-around-store'
import type { ReadOnlySessionMode } from './bot-look-around-policy'

export function botReadOnlySessionMode(
  sessionId: string,
  lookAround: Pick<BotLookAroundStore, 'botOfLook' | 'botOfTidyUp'>
): ReadOnlySessionMode | null {
  if (lookAround.botOfLook(sessionId) !== null) {
    return 'look-around'
  }
  return lookAround.botOfTidyUp(sessionId) !== null ? 'reply-only' : null
}
