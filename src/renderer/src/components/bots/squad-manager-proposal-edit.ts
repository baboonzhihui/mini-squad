import {
  SQUAD_PROPOSAL_MAX_MEMBERS,
  type SquadProposal,
  type SquadProposalMember,
  type SquadRoleProfile
} from './squad-manager-contract'
import {
  isValidCustomSquadRoleId,
  makeCustomSquadRoleId,
  memberToCustomRoleProfile
} from './squad-manager-role-helpers'

export const SQUAD_MAX_MEMBERS = SQUAD_PROPOSAL_MAX_MEMBERS

function uniqueMemberKey(proposal: SquadProposal, base: string): string {
  const taken = new Set(proposal.members.map((member) => member.key))
  if (!taken.has(base)) {
    return base
  }
  for (let index = 2; index < 100; index += 1) {
    const candidate = `${base}-${index}`
    if (!taken.has(candidate)) {
      return candidate
    }
  }
  return `${base}-${Date.now().toString(36)}`
}

function uniqueHandle(proposal: SquadProposal, handle: string): string {
  const taken = new Set(proposal.members.map((member) => member.handle.trim().toLowerCase()))
  if (!taken.has(handle.trim().toLowerCase())) {
    return handle
  }
  for (let index = 2; index < 100; index += 1) {
    const candidate = `${handle}-${index}`
    if (!taken.has(candidate.toLowerCase())) {
      return candidate
    }
  }
  return `${handle}-${Date.now().toString(36)}`
}

function uniqueName(proposal: SquadProposal, name: string): string {
  const taken = new Set(proposal.members.map((member) => member.name.trim().toLowerCase()))
  if (!taken.has(name.trim().toLowerCase())) {
    return name
  }
  for (let index = 2; index < 100; index += 1) {
    const candidate = `${name} ${index}`
    if (!taken.has(candidate.toLowerCase())) {
      return candidate
    }
  }
  return `${name} ${Date.now().toString(36)}`
}

/** Adds a member from a role-library profile, keeping its name/handle unique in the proposal. */
export function addMemberFromRole(
  proposal: SquadProposal,
  role: SquadRoleProfile,
  options: { inlineCustomRole?: SquadRoleProfile } = {}
): SquadProposal {
  if (proposal.members.length >= SQUAD_MAX_MEMBERS) {
    return proposal
  }
  const inlineRole =
    role.source === 'custom' && !options.inlineCustomRole ? undefined : options.inlineCustomRole
  const name = uniqueName(proposal, role.name)
  const handle = uniqueHandle(proposal, role.handle)
  const member: SquadProposalMember = {
    key: uniqueMemberKey(proposal, `m-${role.id}-${proposal.members.length + 1}`),
    roleId: role.id,
    name,
    handle,
    purpose: role.purpose,
    ...(role.watches ? { watches: role.watches } : {}),
    ...(role.does ? { does: role.does } : {}),
    ...(role.reports ? { reports: role.reports } : {}),
    skills: [...role.skills],
    agent: role.defaultAgent,
    ...(role.defaultModel ? { defaultModel: role.defaultModel } : {}),
    ...(role.mascot ? { mascot: role.mascot } : {}),
    selected: true,
    staffing: { mode: 'new' },
    ...(inlineRole ? { customRole: inlineRole, saveRoleToLibrary: false } : {})
  }
  return { ...proposal, members: [...proposal.members, member] }
}

/** A new inline custom member created from the add-member dialog (not saved to library yet). */
export function addInlineCustomMember(
  proposal: SquadProposal,
  profile: SquadRoleProfile
): SquadProposal {
  const takenIds = new Set(proposal.members.map((member) => member.roleId))
  const role: SquadRoleProfile = {
    ...profile,
    source: 'custom',
    id:
      isValidCustomSquadRoleId(profile.id) && !takenIds.has(profile.id)
        ? profile.id
        : makeCustomSquadRoleId(profile.id, takenIds)
  }
  return addMemberFromRole(proposal, role, { inlineCustomRole: role })
}

export function removeProposalMember(proposal: SquadProposal, key: string): SquadProposal {
  return { ...proposal, members: proposal.members.filter((member) => member.key !== key) }
}

export function updateProposalMember(
  proposal: SquadProposal,
  key: string,
  patch: Partial<SquadProposalMember>
): SquadProposal {
  return {
    ...proposal,
    members: proposal.members.map((member) =>
      member.key === key ? { ...member, ...patch } : member
    )
  }
}

/** Clears or replaces a project id the model invented when it is not a real local project. */
export function normalizeIncomingProposal(
  proposal: SquadProposal,
  options: { projectIds: ReadonlySet<string>; defaultProjectId: string }
): { proposal: SquadProposal; notice: string | null } {
  let next = proposal
  let notice: string | null = null
  if (!proposal.projectId || !options.projectIds.has(proposal.projectId)) {
    const fallback =
      options.defaultProjectId && options.projectIds.has(options.defaultProjectId)
        ? options.defaultProjectId
        : ''
    next = { ...next, projectId: fallback }
    notice = fallback
      ? 'AI 引用的项目不存在，已切换为当前默认项目，请确认绑定项目。'
      : 'AI 引用的项目不存在，且本机暂无可用项目，请先选择或添加真实项目。'
  }
  const seenKeys = new Set<string>()
  const members = next.members.map((member, index) => {
    let key = member.key
    if (!key || seenKeys.has(key)) {
      key = `m-${index + 1}-${member.roleId || 'role'}`
      while (seenKeys.has(key)) {
        key = `${key}-${index}`
      }
    }
    seenKeys.add(key)
    // AI output never writes to the global role library; only the owner's explicit button does.
    return { ...member, key, saveRoleToLibrary: false }
  })
  next = { ...next, members }
  return { proposal: next, notice }
}

/** Trims fields and keeps inline custom role profiles in sync with member edits before apply. */
export function prepareProposalForApply(proposal: SquadProposal): SquadProposal {
  return {
    ...proposal,
    groupName: proposal.groupName.trim(),
    members: proposal.members.map((member): SquadProposalMember => {
      const base: SquadProposalMember = {
        key: member.key,
        roleId: member.roleId,
        name: member.name.trim(),
        handle: member.handle.trim(),
        purpose: member.purpose.trim(),
        ...(member.watches?.trim() ? { watches: member.watches.trim() } : {}),
        ...(member.does?.trim() ? { does: member.does.trim() } : {}),
        ...(member.reports?.trim() ? { reports: member.reports.trim() } : {}),
        skills: member.skills.map((skill) => skill.trim()).filter(Boolean),
        agent: member.agent,
        ...(member.defaultModel?.trim() ? { defaultModel: member.defaultModel.trim() } : {}),
        ...(member.mascot ? { mascot: member.mascot } : {}),
        selected: member.selected,
        staffing:
          member.staffing.mode === 'reuse'
            ? { mode: 'reuse', botId: member.staffing.botId }
            : { mode: 'new' },
        saveRoleToLibrary: false
      }
      if (!member.customRole) {
        return base
      }
      const synced = memberToCustomRoleProfile(member, new Set())
      return { ...base, customRole: { ...synced, id: member.roleId, source: 'custom' } }
    })
  }
}
