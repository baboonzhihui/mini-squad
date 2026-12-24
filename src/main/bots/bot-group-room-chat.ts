import { isBotGroupMemberSession } from '../../shared/bots/bot-group'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { runtimeBotGroups } from './bot-group-runtime'

/** A group member hands an item to another in the room they share, where the room's list shows it. */
export function roomChatOf(
  runtime: OrcaRuntimeService,
  writerSessionId: string | undefined,
  botId: string
): string | undefined {
  if (!writerSessionId || !isBotGroupMemberSession(writerSessionId)) {
    return undefined
  }
  const { store } = runtimeBotGroups(runtime)
  const owner = store.memberOf(writerSessionId)
  return owner
    ? store.room(owner.group.id, owner.threadId).members.find((member) => member.botId === botId)
        ?.sessionId
    : undefined
}
