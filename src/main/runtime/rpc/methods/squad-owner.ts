import { InvalidArgumentError, type RpcContext } from '../core'

/** Only the owner's desktop or a human paired device; agents, CLI and mobile/teammate views are refused. */
export function assertSquadOwner(context: Pick<RpcContext, 'caller' | 'callerScope'>): void {
  const caller = context.caller
  const humanOwner =
    caller?.kind === 'desktop' || (caller?.kind === 'paired-device' && caller.agent !== true)
  const scope = context.callerScope?.kind
  if (!humanOwner || scope === 'bot-share' || scope === 'mobile') {
    throw new InvalidArgumentError('Only the owner can use the squad manager.')
  }
}
