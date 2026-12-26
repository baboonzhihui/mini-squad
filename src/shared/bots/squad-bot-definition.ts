// A bot as the Squad manager describes one to make: what a card shows, edits and sends to the host.
import * as z from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import { isBotMascotId } from '../bot-avatar'
import { BOT_AGENTS } from '../bot-types'
import { BotNameSchema } from './bot-record-schemas'

const SKILL_NAME_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/
const SKILL_NAME_RULE = '技能名只能使用 1-64 位小写字母、数字和连字符'
const HANDLE_PATTERN = /^[\p{L}\p{N}_-]+$/u
export const WINDOWS_RESERVED_NAME = /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])$/i

export const SQUAD_BOT_LIMITS = {
  handle: 32,
  purpose: 1000,
  watches: 300,
  does: 500,
  reports: 200,
  model: 256,
  skills: 16
} as const

export const singleLine = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine((value) => !/\p{Cc}/u.test(value), '不能包含控制字符或换行')

/** Becomes a folder name under the bot's `skills/`. */
export const SquadSkillNameSchema = lazyZodSchema(() =>
  z
    .string()
    .regex(SKILL_NAME_PATTERN, SKILL_NAME_RULE)
    .refine((value) => !WINDOWS_RESERVED_NAME.test(value), '技能名不能使用系统保留名称')
)

export const SquadSkillNamesSchema = lazyZodSchema(() =>
  z
    .array(SquadSkillNameSchema)
    .max(SQUAD_BOT_LIMITS.skills, `技能最多 ${SQUAD_BOT_LIMITS.skills} 个`)
    .refine((skills) => new Set(skills).size === skills.length, '技能列表不能重复')
)

export const SquadHandleSchema = lazyZodSchema(() =>
  z
    .string()
    .trim()
    .min(1)
    .max(SQUAD_BOT_LIMITS.handle)
    .regex(HANDLE_PATTERN, '@名称只能包含中文、字母、数字、下划线和连字符')
)

export const SquadMascotSchema = lazyZodSchema(() =>
  z.string().refine((value) => isBotMascotId(value), '无效的头像标识')
)

export const SquadBotDefinitionSchema = lazyZodSchema(() =>
  z.object({
    name: BotNameSchema,
    /** A short name `@` also takes. */
    handle: SquadHandleSchema.optional(),
    purpose: singleLine(SQUAD_BOT_LIMITS.purpose),
    watches: singleLine(SQUAD_BOT_LIMITS.watches).optional(),
    does: singleLine(SQUAD_BOT_LIMITS.does).optional(),
    reports: singleLine(SQUAD_BOT_LIMITS.reports).optional(),
    skills: SquadSkillNamesSchema.default([]),
    agent: z.enum(BOT_AGENTS),
    /** Absent: the engine's own default. */
    model: singleLine(SQUAD_BOT_LIMITS.model).optional(),
    mascot: SquadMascotSchema.optional()
  })
)

export type SquadBotDefinition = z.infer<typeof SquadBotDefinitionSchema>
