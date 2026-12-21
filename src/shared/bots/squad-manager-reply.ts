// Unified parser and stripper for Squad manager replies carrying `squad-proposal` and/or `squad-role` blocks.
import { parseSquadProposal, stripSquadProposalBlocks, type SquadProposal } from './squad-proposal'
import {
  parseSquadRoleAction,
  stripSquadRoleActionBlocks,
  type SquadRoleAction
} from './squad-role-action'

export type SquadManagerReplyParsed = {
  displayText: string
  proposal?: SquadProposal
  proposalError?: string
  roleAction?: SquadRoleAction
  roleActionError?: string
}

/** Strips both `squad-proposal` and `squad-role` fenced blocks (including unclosed trailing blocks while streaming). */
export function stripSquadManagerBlocks(text: string): string {
  return stripSquadRoleActionBlocks(stripSquadProposalBlocks(text))
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** Parses one manager reply into readable display text plus structured proposal/roleAction results. */
export function parseSquadManagerReply(text: string): SquadManagerReplyParsed {
  const displayText = stripSquadManagerBlocks(text)
  const proposal = parseSquadProposal(text)
  const roleAction = parseSquadRoleAction(text)
  return {
    displayText,
    ...(proposal.status === 'ok' ? { proposal: proposal.proposal } : {}),
    ...(proposal.status === 'invalid' ? { proposalError: proposal.error } : {}),
    ...(roleAction.status === 'ok' ? { roleAction: roleAction.action } : {}),
    ...(roleAction.status === 'invalid' ? { roleActionError: roleAction.error } : {})
  }
}
