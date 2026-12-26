// Role templates of earlier releases, read once to turn them into bots, and the six built-in roles a
// new install can add as bots.
import * as z from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import { BOT_AGENTS } from '../bot-types'
import {
  BOT_TEMPLATES_SQUAD,
  SQUAD_ROLE_PRESETS,
  type SquadRolePreset
} from './bot-template-catalog/squad'
import type { BotTemplate } from './bot-templates'
import {
  singleLine,
  SQUAD_BOT_LIMITS,
  SquadHandleSchema,
  SquadMascotSchema,
  SquadSkillNamesSchema,
  WINDOWS_RESERVED_NAME
} from './squad-bot-definition'

const ROLE_ID_PATTERN = /^[a-z0-9][a-z0-9-]{1,63}$/
const BODY_MAX = 4000

/** Role ids are file names under the global roles folder. */
export const SquadRoleIdSchema = lazyZodSchema(() =>
  z
    .string()
    .regex(ROLE_ID_PATTERN)
    .refine((value) => !WINDOWS_RESERVED_NAME.test(value))
)

export const SquadRoleProfileSchema = lazyZodSchema(() =>
  z
    .object({
      id: SquadRoleIdSchema,
      source: z.enum(['builtin', 'custom']),
      name: singleLine(64),
      handle: SquadHandleSchema,
      purpose: singleLine(SQUAD_BOT_LIMITS.purpose),
      watches: singleLine(SQUAD_BOT_LIMITS.watches).optional(),
      does: singleLine(SQUAD_BOT_LIMITS.does).optional(),
      reports: singleLine(SQUAD_BOT_LIMITS.reports).optional(),
      skills: SquadSkillNamesSchema,
      defaultAgent: z.enum(BOT_AGENTS),
      defaultModel: singleLine(SQUAD_BOT_LIMITS.model).optional(),
      mascot: SquadMascotSchema.optional(),
      summary: singleLine(300).optional(),
      /** Markdown 职责补充 */
      body: z
        .string()
        .transform((value) => value.replace(/\r\n?/g, '\n').trim())
        .refine((value) => value.length <= BODY_MAX && !value.includes('\0'))
        .optional()
    })
    .strict()
)

export type SquadRoleProfile = z.infer<typeof SquadRoleProfileSchema>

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
