// The manager's proposed changes to bots, applied only once the owner confirms the card.
import * as z from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import { BOT_AGENTS } from '../bot-types'
import { BotNameSchema } from './bot-record-schemas'
import { SquadModelIssueSchema } from './squad-model-names'
import {
  singleLine,
  SQUAD_BOT_LIMITS,
  SquadBotDefinitionSchema,
  SquadSkillNamesSchema
} from './squad-bot-definition'

export const SQUAD_BOT_ACTION_FENCE = 'squad-bot'
export const SQUAD_BOT_ACTION_MAX_OPS = 8
export const SQUAD_SOUL_MAX_LENGTH = 20_000

const BotIdSchema = lazyZodSchema(() => z.string().trim().min(1).max(128))

export const SquadBotCreateSchema = lazyZodSchema(() =>
  z.object({
    action: z.literal('create'),
    bot: SquadBotDefinitionSchema,
    modelIssue: SquadModelIssueSchema.optional()
  })
)

export const SquadBotUpdateSchema = lazyZodSchema(() =>
  z.object({
    action: z.literal('update'),
    botId: BotIdSchema,
    name: BotNameSchema.optional(),
    agent: z.enum(BOT_AGENTS).optional(),
    /** null: back to the engine's own default. */
    model: singleLine(SQUAD_BOT_LIMITS.model).nullable().optional(),
    /** Set by the host, for a model name it could not turn into an id. */
    modelIssue: SquadModelIssueSchema.optional(),
    /** The whole new SOUL.md. */
    soul: z
      .string()
      .trim()
      .min(1)
      .max(SQUAD_SOUL_MAX_LENGTH)
      .refine((value) => !value.includes('\0'), '职责说明不能包含空字符')
      .optional(),
    addSkills: SquadSkillNamesSchema.optional(),
    removeSkills: SquadSkillNamesSchema.optional()
  })
)

export const SquadBotDeleteSchema = lazyZodSchema(() =>
  z.object({ action: z.literal('delete'), botId: BotIdSchema })
)

export type SquadBotUpdate = z.infer<typeof SquadBotUpdateSchema>

export function squadBotUpdateChanges(update: SquadBotUpdate): boolean {
  return (
    update.name !== undefined ||
    update.agent !== undefined ||
    update.model !== undefined ||
    update.soul !== undefined ||
    (update.addSkills?.length ?? 0) + (update.removeSkills?.length ?? 0) > 0
  )
}

export const SquadBotOperationSchema = lazyZodSchema(() =>
  z.discriminatedUnion('action', [SquadBotCreateSchema, SquadBotUpdateSchema, SquadBotDeleteSchema])
)
export type SquadBotOperation = z.infer<typeof SquadBotOperationSchema>

export const SquadBotOperationsSchema = lazyZodSchema(() =>
  z
    .array(SquadBotOperationSchema)
    .min(1)
    .max(SQUAD_BOT_ACTION_MAX_OPS)
    .superRefine((operations, ctx) => {
      const seen = new Set<string>()
      operations.forEach((operation, index) => {
        const target =
          operation.action === 'create'
            ? `name:${operation.bot.name.toLowerCase()}`
            : `id:${operation.botId}`
        if (seen.has(target)) {
          ctx.addIssue({ code: 'custom', path: [index], message: '同一个 Bot 只能出现一次' })
        }
        seen.add(target)
        if (operation.action === 'update' && !squadBotUpdateChanges(operation)) {
          ctx.addIssue({ code: 'custom', path: [index], message: '没有写明要改什么' })
        }
      })
    })
)

export const SquadBotActionSchema = lazyZodSchema(() =>
  z.object({
    version: z.literal(1),
    actionId: z
      .string()
      .regex(/^[A-Za-z0-9][A-Za-z0-9_-]{2,79}$/, 'actionId 需为 3-80 位字母、数字、下划线或连字符'),
    summary: z.string().trim().max(500).optional(),
    operations: SquadBotOperationsSchema
  })
)
export type SquadBotAction = z.infer<typeof SquadBotActionSchema>

/** One operation's outcome, in the order sent. */
export type SquadBotOperationResult =
  | { ok: true; botId: string; name: string }
  | { ok: false; error: string }
