import { HandoffCircuitBreaker } from '../../shared/squad/handoff-protocol'

/** Counts each request's hand-offs on this host, so members can't wake each other forever. */
export const groupHandoffBreaker = new HandoffCircuitBreaker()
