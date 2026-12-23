// Squad role profiles shared by the manager conversation, the global role library and proposal apply.
import * as z from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import { isBotMascotId } from '../bot-avatar'
import { BOT_AGENTS, type BotAgent } from '../bot-types'
import {
  BOT_TEMPLATES_SQUAD,
  SQUAD_ROLE_PRESETS,
  type SquadRolePreset
} from './bot-template-catalog/squad'
import type { BotTemplate } from './bot-templates'

/** Role ids become file names under the global roles folder; never build one from a display name. */
export const SQUAD_ROLE_ID_PATTERN = /^[a-z0-9][a-z0-9-]{1,63}$/
export const SQUAD_ROLE_ID_RULE =
  '角色 id 只能使用 2-64 位小写字母、数字和连字符，且以字母或数字开头'

export const SQUAD_SKILL_NAME_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/
export const SQUAD_SKILL_NAME_RULE = '技能名只能使用 1-64 位小写字母、数字和连字符'

const WINDOWS_RESERVED_NAME = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/i
const HANDLE_PATTERN = /^[\p{L}\p{N}_-]+$/u

export const SQUAD_ROLE_LIMITS = {
  name: 64,
  handle: 32,
  purpose: 1000,
  watches: 300,
  does: 500,
  reports: 200,
  summary: 300,
  body: 4000,
  defaultModel: 256,
  skills: 16
} as const

const singleLine = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine((value) => !/\p{Cc}/u.test(value), '不能包含控制字符或换行')

const optionalLine = (max: number) => singleLine(max).optional()

export const SquadRoleIdSchema = lazyZodSchema(() =>
  z
    .string()
    .regex(SQUAD_ROLE_ID_PATTERN, SQUAD_ROLE_ID_RULE)
    .refine((value) => !WINDOWS_RESERVED_NAME.test(value), '角色 id 不能使用系统保留名称')
)

export const SquadRoleSkillSchema = lazyZodSchema(() =>
  z
    .string()
    .regex(SQUAD_SKILL_NAME_PATTERN, SQUAD_SKILL_NAME_RULE)
    .refine((value) => !WINDOWS_RESERVED_NAME.test(value), '技能名不能使用系统保留名称')
)

export const SquadRoleHandleSchema = lazyZodSchema(() =>
  z
    .string()
    .trim()
    .min(1)
    .max(SQUAD_ROLE_LIMITS.handle)
    .regex(HANDLE_PATTERN, '角色 handle 只能包含中文/字母、数字、下划线和连字符')
)

export const SquadRoleNameSchema = lazyZodSchema(() => singleLine(SQUAD_ROLE_LIMITS.name))

export const SquadRolePurposeSchema = lazyZodSchema(() => singleLine(SQUAD_ROLE_LIMITS.purpose))

export const SquadRoleSkillsSchema = lazyZodSchema(() =>
  z
    .array(SquadRoleSkillSchema)
    .max(SQUAD_ROLE_LIMITS.skills)
    .refine((skills) => new Set(skills).size === skills.length, '技能列表不能重复')
)

export const SquadRoleMascotSchema = lazyZodSchema(() =>
  z.string().refine((value) => isBotMascotId(value), '无效的吉祥物标识')
)

export const SquadRoleBodySchema = lazyZodSchema(() =>
  z
    .string()
    .transform((value) => value.replace(/\r\n?/g, '\n').trim())
    .refine(
      (value) => value.length <= SQUAD_ROLE_LIMITS.body,
      `职责补充不能超过 ${SQUAD_ROLE_LIMITS.body} 字符`
    )
    .refine((value) => !value.includes('\0'), '职责补充不能包含空字符')
)

export const SquadRoleProfileSchema = lazyZodSchema(() =>
  z
    .object({
      id: SquadRoleIdSchema,
      source: z.enum(['builtin', 'custom']),
      name: SquadRoleNameSchema,
      handle: SquadRoleHandleSchema,
      purpose: SquadRolePurposeSchema,
      watches: optionalLine(SQUAD_ROLE_LIMITS.watches),
      does: optionalLine(SQUAD_ROLE_LIMITS.does),
      reports: optionalLine(SQUAD_ROLE_LIMITS.reports),
      skills: SquadRoleSkillsSchema,
      defaultAgent: z.enum(BOT_AGENTS),
      /** Preferred model only when creating or starting chats; the owner may override it manually. */
      defaultModel: optionalLine(SQUAD_ROLE_LIMITS.defaultModel),
      mascot: SquadRoleMascotSchema.optional(),
      summary: optionalLine(SQUAD_ROLE_LIMITS.summary),
      /** Markdown 职责补充，写入角色 Markdown 的正文。 */
      body: SquadRoleBodySchema.optional()
    })
    .strict()
)

export type SquadRoleProfile = z.infer<typeof SquadRoleProfileSchema>

/** A role as clients may submit to `squad.roles.save`; the host stores builtins as user overrides. */
export const SquadRoleProfileInputSchema = lazyZodSchema(() =>
  SquadRoleProfileSchema.extend({
    source: z.enum(['builtin', 'custom']).optional()
  }).strict()
)

export type SquadRoleProfileInput = z.infer<typeof SquadRoleProfileInputSchema>

/** Pure conversion from the built-in preset catalog + template catalog into role profiles. */
export function squadRoleProfilesFromBuiltins(
  presets: readonly SquadRolePreset[] = SQUAD_ROLE_PRESETS,
  templates: readonly BotTemplate[] = BOT_TEMPLATES_SQUAD
): SquadRoleProfile[] {
  const byId = new Map(templates.map((template) => [template.id, template]))
  return presets.flatMap((preset) => {
    const template = byId.get(preset.templateId)
    if (!template) {
      return []
    }
    return [
      {
        id: preset.templateId,
        source: 'builtin' as const,
        name: preset.defaultName,
        handle: preset.handle,
        purpose: template.line,
        ...(template.watches ? { watches: template.watches } : {}),
        ...(template.does ? { does: template.does } : {}),
        ...(template.reports ? { reports: template.reports } : {}),
        skills: [...template.skills],
        defaultAgent: preset.defaultAgent,
        ...(template.mascot ? { mascot: template.mascot } : {}),
        summary: preset.summary
      }
    ]
  })
}

export const SQUAD_BUILTIN_ROLE_PROFILES: readonly SquadRoleProfile[] =
  squadRoleProfilesFromBuiltins()

const BUILTIN_ROLE_IDS: ReadonlySet<string> = new Set(
  SQUAD_BUILTIN_ROLE_PROFILES.map((profile) => profile.id)
)

export function isBuiltinSquadRoleId(id: string): boolean {
  return BUILTIN_ROLE_IDS.has(id)
}

export function builtinSquadRoleProfile(id: string): SquadRoleProfile | null {
  return SQUAD_BUILTIN_ROLE_PROFILES.find((profile) => profile.id === id) ?? null
}

/** Fields that define what a role does; source and internal ordering are not differences. */
export function sameSquadRoleDefinition(left: SquadRoleProfile, right: SquadRoleProfile): boolean {
  return (
    left.id === right.id &&
    left.name === right.name &&
    left.handle === right.handle &&
    left.purpose === right.purpose &&
    (left.watches ?? '') === (right.watches ?? '') &&
    (left.does ?? '') === (right.does ?? '') &&
    (left.reports ?? '') === (right.reports ?? '') &&
    left.skills.length === right.skills.length &&
    left.skills.every((skill, index) => skill === right.skills[index]) &&
    left.defaultAgent === right.defaultAgent &&
    (left.defaultModel ?? '') === (right.defaultModel ?? '') &&
    (left.mascot ?? '') === (right.mascot ?? '') &&
    (left.summary ?? '') === (right.summary ?? '') &&
    (left.body ?? '') === (right.body ?? '')
  )
}

export function isBuiltinSquadRoleModified(role: SquadRoleProfile): boolean {
  if (role.source !== 'builtin') {
    return false
  }
  const base = builtinSquadRoleProfile(role.id)
  return base ? !sameSquadRoleDefinition(role, base) : false
}

/** The display engine name a member gets when a role does not pick one. */
export function defaultSquadRoleAgent(profile: Pick<SquadRoleProfile, 'defaultAgent'>): BotAgent {
  return profile.defaultAgent
}
