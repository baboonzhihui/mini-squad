import { HandoffCircuitBreaker } from '../../shared/squad/handoff-protocol'
import type { BotGroupMessage } from '../../shared/bots/bot-group'

/** Counts each request's hand-offs on this host, so members can't wake each other forever. */
export const groupHandoffBreaker = new HandoffCircuitBreaker()

const MANAGER_GRANTS_MAX = 2
const HANDOFFS_MAX = 36

/** Whether the manager may still let a request go on after `hops` hand-offs since its last grant;
 *  past this only the owner can. */
export function managerMayGrant(grants: BotGroupMessage['managerGrants'], hops: number): boolean {
  return (grants?.times ?? 0) < MANAGER_GRANTS_MAX && (grants?.hops ?? 0) + hops < HANDOFFS_MAX
}
