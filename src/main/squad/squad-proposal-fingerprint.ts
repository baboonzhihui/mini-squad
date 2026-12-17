// Stable content fingerprint for a squad proposal, used to reject reusing a proposalId for different plans.
import { createHash } from 'node:crypto'
import type { SquadProposal, SquadProposalMember } from '../../shared/bots/squad-proposal'
import type { SquadRoleProfile } from '../../shared/bots/squad-role-profile'

function roleFingerprint(role: SquadRoleProfile): Record<string, unknown> {
  return {
    id: role.id,
    source: role.source,
    name: role.name,
    handle: role.handle,
    purpose: role.purpose,
    watches: role.watches ?? null,
    does: role.does ?? null,
    reports: role.reports ?? null,
    skills: [...role.skills],
    defaultAgent: role.defaultAgent,
    mascot: role.mascot ?? null,
    summary: role.summary ?? null,
    body: role.body?.replace(/\r\n?/g, '\n').trim() ?? null
  }
}

function memberFingerprint(member: SquadProposalMember): Record<string, unknown> {
  return {
    key: member.key,
    roleId: member.roleId,
    name: member.name,
    handle: member.handle,
    purpose: member.purpose,
    watches: member.watches ?? null,
    does: member.does ?? null,
    reports: member.reports ?? null,
    skills: [...member.skills],
    agent: member.agent,
    mascot: member.mascot ?? null,
    selected: true,
    staffing:
      member.staffing.mode === 'reuse'
        ? { mode: 'reuse', botId: member.staffing.botId }
        : { mode: 'new' },
    customRole: member.customRole ? roleFingerprint(member.customRole) : null,
    saveRoleToLibrary: member.customRole ? member.saveRoleToLibrary === true : false
  }
}

/** sha256 of the selected plan content (order preserved); managerSummary/groupDescription included. */
export function squadProposalFingerprint(proposal: SquadProposal): string {
  const canonical = {
    version: proposal.version,
    proposalId: proposal.proposalId,
    groupName: proposal.groupName,
    projectId: proposal.projectId,
    groupDescription: proposal.groupDescription ?? null,
    managerSummary: proposal.managerSummary ?? null,
    members: proposal.members.filter((member) => member.selected).map(memberFingerprint)
  }
  return createHash('sha256').update(JSON.stringify(canonical)).digest('hex')
}
