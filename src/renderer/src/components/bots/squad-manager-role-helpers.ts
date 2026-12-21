import {
  isBuiltinSquadRoleId,
  SQUAD_ROLE_ID_PATTERN,
  SQUAD_ROLE_LIMITS,
  SQUAD_SKILL_NAME_PATTERN,
  type SquadProposalMember,
  type SquadRoleProfile
} from './squad-manager-contract'

export const SQUAD_HANDLE_MAX_LENGTH = SQUAD_ROLE_LIMITS.handle
export const SQUAD_PURPOSE_MAX_LENGTH = SQUAD_ROLE_LIMITS.purpose
export const SQUAD_WATCHES_MAX_LENGTH = SQUAD_ROLE_LIMITS.watches
export const SQUAD_DOES_MAX_LENGTH = SQUAD_ROLE_LIMITS.does
export const SQUAD_REPORTS_MAX_LENGTH = SQUAD_ROLE_LIMITS.reports

const HANDLE_PATTERN = /^[\p{L}\p{N}_-]+$/u
const WINDOWS_RESERVED_NAME = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/i
const SKILL_SPLIT = /[,，、;；\n]+/u

export function isValidCustomSquadRoleId(id: string): boolean {
  return (
    SQUAD_ROLE_ID_PATTERN.test(id) && !WINDOWS_RESERVED_NAME.test(id) && !isBuiltinSquadRoleId(id)
  )
}

export function makeCustomSquadRoleId(base: string, taken: ReadonlySet<string>): string {
  const slug =
    base
      .toLowerCase()
      .replace(/^custom-/, '')
      .replace(/[^a-z0-9-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 20) || 'role'
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const suffix = Math.random().toString(36).slice(2, 7)
    const id = `custom-${slug}-${suffix}`
    if (isValidCustomSquadRoleId(id) && !taken.has(id)) {
      return id
    }
  }
  return `custom-role-${Date.now().toString(36)}`
}

export function parseSquadSkillsText(text: string): string[] {
  const seen = new Set<string>()
  const skills: string[] = []
  for (const part of text.split(SKILL_SPLIT)) {
    const skill = part.trim()
    if (!skill || seen.has(skill)) {
      continue
    }
    seen.add(skill)
    skills.push(skill)
  }
  return skills
}

export function squadSkillsError(skills: readonly string[]): string | null {
  if (skills.length > SQUAD_ROLE_LIMITS.skills) {
    return `技能最多 ${SQUAD_ROLE_LIMITS.skills} 个`
  }
  if (skills.some((skill) => !SQUAD_SKILL_NAME_PATTERN.test(skill))) {
    return '技能名只能使用 1-64 位小写字母、数字和连字符'
  }
  return null
}

export function squadHandleError(handle: string): string | null {
  const trimmed = handle.trim()
  if (!trimmed) {
    return '请输入 handle'
  }
  if (trimmed.length > SQUAD_HANDLE_MAX_LENGTH) {
    return `handle 不能超过 ${SQUAD_HANDLE_MAX_LENGTH} 个字符`
  }
  if (!HANDLE_PATTERN.test(trimmed)) {
    return 'handle 只能包含中文/字母、数字、下划线和连字符'
  }
  return null
}

function roleProfileFromMember(member: SquadProposalMember, id: string): SquadRoleProfile {
  const base = member.customRole
  return {
    id,
    source: 'custom',
    name: member.name.trim(),
    handle: member.handle.trim(),
    purpose: member.purpose.trim(),
    ...(member.watches?.trim() ? { watches: member.watches.trim() } : {}),
    ...(member.does?.trim() ? { does: member.does.trim() } : {}),
    ...(member.reports?.trim() ? { reports: member.reports.trim() } : {}),
    skills: [...member.skills],
    defaultAgent: member.agent,
    ...(member.defaultModel ? { defaultModel: member.defaultModel } : {}),
    ...(member.mascot ? { mascot: member.mascot } : {}),
    ...(base?.summary ? { summary: base.summary } : {}),
    ...(base?.body ? { body: base.body } : {})
  }
}

/**
 * The custom role profile to send to squad.roles.save from current member edits.
 * Never reuses an id that already exists in the library, so saving a template cannot overwrite it.
 */
export function memberToCustomRoleProfile(
  member: SquadProposalMember,
  existingIds: ReadonlySet<string>
): SquadRoleProfile {
  const base = member.customRole
  const id =
    base && isValidCustomSquadRoleId(base.id) && !existingIds.has(base.id)
      ? base.id
      : makeCustomSquadRoleId(base?.id ?? member.roleId ?? member.name, existingIds)
  return roleProfileFromMember(member, id)
}

/** Whether the library role's content is identical to what the member currently defines. */
export function memberRoleProfileMatches(
  member: SquadProposalMember,
  role: SquadRoleProfile
): boolean {
  if (role.source !== 'custom') {
    return false
  }
  const profile = roleProfileFromMember(member, role.id)
  return (
    role.name === profile.name &&
    role.handle === profile.handle &&
    role.purpose === profile.purpose &&
    (role.watches ?? '') === (profile.watches ?? '') &&
    (role.does ?? '') === (profile.does ?? '') &&
    (role.reports ?? '') === (profile.reports ?? '') &&
    role.skills.length === profile.skills.length &&
    role.skills.every((skill, index) => skill === profile.skills[index]) &&
    role.defaultAgent === profile.defaultAgent &&
    (role.defaultModel ?? '') === (profile.defaultModel ?? '') &&
    (role.mascot ?? '') === (profile.mascot ?? '') &&
    (role.summary ?? '') === (profile.summary ?? '') &&
    (role.body ?? '') === (profile.body ?? '')
  )
}
