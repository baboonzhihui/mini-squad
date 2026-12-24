// Turns one proposal member into a new bot: built-in roles use the template package path;
// custom roles get a seeded SOUL.md and generated SKILL.md files in the bot's own skills/ folder.
import type { Bot } from '../../shared/bot-types'
import { mascotAvatar } from '../../shared/bot-avatar'
import type { SquadProposal, SquadProposalMember } from '../../shared/bots/squad-proposal'
import type { SquadRoleProfile } from '../../shared/bots/squad-role-profile'
import type { BotProposalSeed } from '../../shared/bots/bot-proposal'
import { botTemplate } from '../../shared/bots/bot-templates'
import type { BotOwnSkillSeed } from '../../shared/rpc-contract/bots-lifecycle-params'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import type { BotTemplateCreateDeps } from '../bots/bot-template-create'
import { createBotFromTemplate } from '../bots/bot-template-create'
import { applyBotOwnSkillFiles, applyBotOwnSkills } from '../bots/bot-own-skill-package'
import { BOT_TEMPLATE_SKILL_TEXT } from '../bots/bot-template-skill-text'

function compactLine(value: string, max: number): string {
  const compact = value.replace(/\s+/g, ' ').trim()
  return compact.length > max ? `${compact.slice(0, max - 1)}…` : compact
}

/** SKILL.md for a role skill: built-in template skills keep their authored text, others are generated. */
export function squadRoleSkillMarkdown(role: SquadRoleProfile, skill: string): string {
  const known = Object.hasOwn(BOT_TEMPLATE_SKILL_TEXT, skill)
    ? (BOT_TEMPLATE_SKILL_TEXT as Record<string, unknown>)[skill]
    : undefined
  if (typeof known === 'string') {
    return known
  }
  const description = compactLine(role.does ?? role.summary ?? role.purpose, 200)
  const lines = [
    `# ${role.name} · ${skill}`,
    '',
    role.purpose,
    ...(role.does ? ['', '## 核心职责', '', role.does] : []),
    ...(role.watches ? ['', '## 关注范围', '', role.watches] : []),
    ...(role.reports ? ['', '## 汇报方式', '', role.reports] : []),
    ...(role.body ? ['', '## 职责补充', '', role.body] : []),
    ''
  ]
  return `---\nname: ${skill}\ndescription: ${JSON.stringify(description)}\n---\n\n${lines.join('\n')}`
}

export function squadRoleSkillSeeds(
  role: SquadRoleProfile,
  skills: readonly string[]
): BotOwnSkillSeed[] {
  return [...new Set(skills)].map((name) => ({
    name,
    content: squadRoleSkillMarkdown(role, name)
  }))
}

function memberSeed(member: SquadProposalMember, role: SquadRoleProfile): BotProposalSeed {
  const watches = member.watches ?? role.watches
  const does = member.does ?? role.does
  const reports = member.reports ?? role.reports
  return {
    purpose: member.purpose,
    ...(watches ? { watches } : {}),
    ...(does ? { does } : {}),
    ...(reports ? { reports } : {}),
    ...(role.source === 'builtin' ? { templateId: role.id } : {})
  }
}

export async function createSquadMemberBot(
  runtime: OrcaRuntimeService,
  deps: BotTemplateCreateDeps,
  proposal: SquadProposal,
  member: SquadProposalMember,
  role: SquadRoleProfile
): Promise<Bot> {
  const seed = memberSeed(member, role)
  const avatar = member.mascot ? mascotAvatar(member.mascot) : undefined
  const defaultModel = member.defaultModel ?? role.defaultModel
  const base = {
    name: member.name,
    agent: member.agent,
    ...(defaultModel ? { launch: { model: defaultModel } } : {}),
    ...(avatar ? { avatar } : {}),
    projectId: proposal.projectId,
    seed,
    squad: true as const,
    skipKickoff: true as const
  }
  const template = role.source === 'builtin' ? botTemplate(role.id) : null
  if (template) {
    const created = await createBotFromTemplate(
      deps,
      { ...base, fromTemplate: { id: template.id, skills: [...member.skills] } },
      { handle: member.handle }
    )
    const templateSkills = new Set<string>(template.skills)
    const extraSkills = squadRoleSkillSeeds(
      role,
      member.skills.filter((skill) => !templateSkills.has(skill))
    )
    return applyBotOwnSkillFiles(deps, created, extraSkills)
  }
  const created = await runtime.bots.create(base, { handle: member.handle })
  const skills = squadRoleSkillSeeds(role, member.skills)
  return skills.length > 0 ? applyBotOwnSkills(deps, created, skills) : created
}
