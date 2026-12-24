// Shared wire types for the system Squad manager conversation and proposal apply.
import type { BotAgent } from '../bot-types'
import type { BotLaunch } from './bot-launch'
import type { BotGroup } from './bot-group-schema'
import type { SquadProposal } from './squad-proposal'
import type { SquadRoleAction } from './squad-role-action'

export type SquadManagerUnavailableReason = 'bots_disabled' | 'no_engine'

export type SquadManagerStatus = {
  available: boolean
  reason: SquadManagerUnavailableReason | null
  message: string | null
  /** Engine the manager conversation currently runs on, once one is chosen. */
  engine: BotAgent | null
  launch?: BotLaunch
  /** Engines that can start a chat on this host right now. */
  agents: BotAgent[]
  defaultAgent: BotAgent | null
  /** Every known bot engine that cannot start here, and why. */
  unavailable: Partial<Record<BotAgent, string>>
  sessionId: string | null
  folderWorkspaceId?: string | null
}

export type SquadManagerHistoryMessage = {
  id: string
  role: 'user' | 'assistant'
  text: string
  createdAt: number
  /** The engine that wrote this reply. */
  agent?: BotAgent
  /** Assistant reply with proposal / role-action blocks stripped, when the reply had any. */
  displayText?: string
  proposal?: SquadProposal
  proposalError?: string
  roleAction?: SquadRoleAction
  roleActionError?: string
}

export type SquadManagerHistory = {
  sessionId: string | null
  agent: BotAgent | null
  launch?: BotLaunch
  messages: SquadManagerHistoryMessage[]
  /** The question being answered right now; `squad.manager.follow` watches it. */
  answering?: string
}

export type SquadManagerStreamFrame =
  | { type: 'start'; sessionId: string; agent: BotAgent }
  | { type: 'progress'; text: string }
  | {
      type: 'done'
      sessionId: string
      agent: BotAgent
      message: SquadManagerHistoryMessage
    }
  | {
      type: 'error'
      code:
        | 'bots_disabled'
        | 'no_engine'
        | 'send_failed'
        | 'turn_failed'
        | 'timeout'
        | 'cancelled'
        | 'unknown'
      message: string
    }

export type SquadProposalApplyResult = {
  group: BotGroup
  /** Bots newly created by this call. */
  created: number
  /** Bots reused in this call (existing bots plus bots created by an earlier interrupted attempt). */
  reused: number
  botIds: string[]
}
