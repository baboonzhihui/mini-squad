// A Squad manager reply: the words to show, and the card its one block asks for.
import {
  SQUAD_BOT_ACTION_FENCE,
  SquadBotActionSchema,
  type SquadBotAction
} from './squad-bot-action'
import { SQUAD_PROPOSAL_FENCE, SquadProposalSchema, type SquadProposal } from './squad-proposal'
import {
  SQUAD_MEMORY_FENCE,
  SquadMemoryNoteSchema,
  type SquadMemoryNote
} from './squad-memory-note'
import { readSquadBlock, stripSquadBlocks } from './squad-reply-block'

export type SquadManagerReplyParsed = {
  displayText: string
  proposal?: SquadProposal
  proposalError?: string
  botAction?: SquadBotAction
  botActionError?: string
  memory?: SquadMemoryNote
}

/** `squad-role` cards came from the role templates of earlier releases. */
const FENCES = [SQUAD_PROPOSAL_FENCE, SQUAD_BOT_ACTION_FENCE, SQUAD_MEMORY_FENCE, 'squad-role']

/** The reply without its blocks, one still streaming included. */
export function stripSquadManagerBlocks(text: string): string {
  return stripSquadBlocks(text, FENCES)
}

/** Version 1 members named role templates, which no longer exist. */
function isTemplateProposal(value: unknown): boolean {
  return typeof value === 'object' && value !== null && 'version' in value && value.version === 1
}

export function parseSquadManagerReply(text: string): SquadManagerReplyParsed {
  const proposal = readSquadBlock(
    text,
    SQUAD_PROPOSAL_FENCE,
    SquadProposalSchema,
    isTemplateProposal
  )
  const botAction = readSquadBlock(text, SQUAD_BOT_ACTION_FENCE, SquadBotActionSchema)
  const memory = readSquadBlock(text, SQUAD_MEMORY_FENCE, SquadMemoryNoteSchema)
  return {
    displayText: stripSquadManagerBlocks(text),
    ...(proposal.status === 'ok' ? { proposal: proposal.value } : {}),
    ...(proposal.status === 'invalid' ? { proposalError: proposal.error } : {}),
    ...(botAction.status === 'ok' ? { botAction: botAction.value } : {}),
    ...(botAction.status === 'invalid' ? { botActionError: botAction.error } : {}),
    ...(memory.status === 'ok' ? { memory: memory.value } : {})
  }
}
