// Stable content fingerprint for a squad proposal, used to reject reusing a proposalId for different plans.
import { createHash } from 'node:crypto'
import type { SquadProposal } from '../../shared/bots/squad-proposal'

/** Covers what applying it does; a reworded summary or reason is still the same plan. */
export function squadProposalFingerprint(proposal: SquadProposal): string {
  const { proposalId, groupName, projectId, leadKey, sourceUrl, members } = proposal
  const canonical = {
    proposalId,
    groupName,
    projectId,
    leadKey: leadKey ?? null,
    ...(sourceUrl ? { sourceUrl } : {}),
    members: members.map((member) =>
      member.kind === 'existing'
        ? {
            key: member.key,
            botId: member.botId,
            ...(member.agent === undefined ? {} : { agent: member.agent }),
            ...(member.model === undefined ? {} : { model: member.model })
          }
        : { key: member.key, bot: Object.entries(member.bot).toSorted() }
    )
  }
  return createHash('sha256').update(JSON.stringify(canonical)).digest('hex')
}
