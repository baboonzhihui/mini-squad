// Shared wire types for the system Squad manager conversation and proposal apply.
import type { BotAgent } from '../bot-types'
import type { BotLaunch } from './bot-launch'
import type { BotGroup } from './bot-group-schema'
import type { SquadProposal } from './squad-proposal'
import type { SquadBotAction } from './squad-bot-action'
import type { SquadMemoryNote } from './squad-memory-note'

export type SquadManagerUnavailableReason = 'bots_disabled' | 'no_engine'

/** What it is called until its owner names it, and what it is once they have. */
export const SQUAD_MANAGER_TITLE = '管家'

export type SquadManagerProfile = {
  name: string
  /** The picture its owner picked; null keeps its own icon. */
  avatar: string | null
}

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
  /** What became of the role templates of earlier releases, once they were turned into bots. */
  templatesConverted?: SquadTemplatesConverted
}

export type SquadTemplatesConverted = {
  at: number
  /** Bots made from templates, by name. */
  created: string[]
  /** Templates the owner had edited whose bot already existed, so the bot's own words were kept. */
  kept: string[]
}

/** An image the owner attached, in this computer's attachment store. */
export type SquadManagerImage = { path: string; name: string }

export type SquadManagerHistoryMessage = {
  id: string
  role: 'user' | 'assistant'
  text: string
  /** What the owner attached; the text names each as [Image #N]. */
  images?: SquadManagerImage[]
  createdAt: number
  /** The engine that wrote this reply. */
  agent?: BotAgent
  /** The engine session that wrote it. */
  sessionId?: string
  /** Assistant reply without its card blocks, when the reply had any. */
  displayText?: string
  proposal?: SquadProposal
  proposalError?: string
  botAction?: SquadBotAction
  botActionError?: string
  /** Facts this reply put in the manager's memory, and ones it took out. */
  memory?: SquadMemoryNote
  /** A record that it judged a group's stopped hand-offs: no part of its talk with its owner. Kept
   *  as an assistant message so earlier releases still read the file. */
  arbitration?: SquadManagerArbitrationRecord
  /** A command and its result, which no engine is told as talk. */
  command?: 'compact'
}

export type SquadManagerArbitrationRecord = {
  groupId: string
  outcome: 'continued' | 'redirected' | 'needs-you'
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
  /** Bots that already existed, those an earlier interrupted attempt made included. */
  reused: number
}
