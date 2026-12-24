import { isBotGroupMemberSession } from '../../shared/bots/bot-group'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { InvalidArgumentError, type RpcContext } from '../runtime/rpc/core'
import { runtimeBotGroups } from './bot-group-runtime'

/** True for every non-group session, and for a group member session while it is still a member. */
export function botGroupSessionMembershipCurrent(
  runtime: OrcaRuntimeService,
  sessionId: string
): boolean {
  return (
    !isBotGroupMemberSession(sessionId) ||
    runtimeBotGroups(runtime).store.memberOf(sessionId) !== null
  )
}

/** Any caller, a person or an agent, may operate a group member session while it is still a member. */
export function assertBotGroupSessionAccess(runtime: OrcaRuntimeService, sessionId: string): void {
  if (!botGroupSessionMembershipCurrent(runtime, sessionId)) {
    throw new Error('This bot is no longer a member of the group.')
  }
}

/** A person at this app or their paired device; never an agent, nor a teammate a bot is shared with. */
export function isBotGroupOwnerCaller(
  context: Pick<RpcContext, 'caller' | 'callerScope'>
): boolean {
  const { caller } = context
  return (
    context.callerScope?.kind !== 'bot-share' &&
    (caller?.kind === 'desktop' || (caller?.kind === 'paired-device' && caller.agent !== true))
  )
}

export const BOT_GROUP_ROOM_CARD_REFUSAL =
  "This card can't show in a group room, so none was shown. Ask your owner to request this in your Home chat."

/** A room draws only its members' turns, so a card written into a member's session would never show. */
export function refuseBotGroupRoomCard(sessionId: string): void {
  if (isBotGroupMemberSession(sessionId)) {
    throw new InvalidArgumentError(BOT_GROUP_ROOM_CARD_REFUSAL)
  }
}
