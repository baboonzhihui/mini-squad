// Which bot sessions are held read-only: look-around reads, tidy-up and the Squad manager reply without tools.
import type { Bot } from '../../shared/bot-types'
import type { BotLookAroundStore } from './bot-look-around-store'
import type { ReadOnlySessionMode } from './bot-look-around-policy'
import { readAgentSessionRecordStore } from '../runtime/orchestration/addressing/session-lineage/structured-session-lineage'

export function botReadOnlySessionMode(
  sessionId: string,
  lookAround: Pick<BotLookAroundStore, 'botOfLook' | 'botOfTidyUp'>,
  botByHome: (workspaceId: string | null | undefined) => Pick<Bot, 'systemRole'> | null | undefined
): ReadOnlySessionMode | null {
  const record = readAgentSessionRecordStore()?.getRecord(sessionId)
  if (record && botByHome(record.location.workspaceId)?.systemRole === 'squad-manager') {
    return 'reply-only'
  }
  if (lookAround.botOfLook(sessionId) !== null) {
    return 'look-around'
  }
  return lookAround.botOfTidyUp(sessionId) !== null ? 'reply-only' : null
}
