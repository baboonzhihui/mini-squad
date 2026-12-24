import * as z from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import { BOT_AGENTS } from '../bot-types'
import { BotLaunchSchema } from '../bots/bot-launch'
import {
  SquadRoleIdSchema,
  SquadRoleProfileInputSchema,
  SquadRoleProfileSchema
} from '../bots/squad-role-profile'
import { SquadProposalSchema } from '../bots/squad-proposal'

export const SquadWriteLockStatusParams = lazyZodSchema(() =>
  z.object({
    repoPath: z.string().trim().min(1)
  })
)

export const SquadTempWorktreeCreateParams = lazyZodSchema(() =>
  z.object({
    repoPath: z.string().trim().min(1),
    botId: z.string().trim().min(1),
    taskId: z.string().trim().min(1),
    baseBranch: z.string().trim().min(1).optional()
  })
)

export const SquadTempWorktreeListParams = lazyZodSchema(() =>
  z
    .object({
      repoPath: z.string().trim().min(1).optional()
    })
    .optional()
)

export const SquadTempWorktreeHandleParams = lazyZodSchema(() =>
  z.object({
    worktreePath: z.string().trim().min(1)
  })
)

export const SquadHandoffValidateParams = lazyZodSchema(() =>
  z.object({
    text: z.string()
  })
)

export const SquadHandoffResetCircuitBreakerParams = lazyZodSchema(() =>
  z.object({
    groupId: z.string().trim().min(1),
    rootRequestId: z.string().trim().min(1),
    /** The paused line whose held members should be woken; older clients only reset the count. */
    pausedMessageId: z.string().trim().min(1).optional()
  })
)

export const SquadHandoffStatusParams = lazyZodSchema(() =>
  z.object({
    groupId: z.string().trim().min(1)
  })
)

const emptyParams = () => z.object({}).optional()

export const SquadRolesListParams = lazyZodSchema(emptyParams)

/** Accepts `{ role }` (recommended) or a bare role profile; built-in ids store a user override. */
export const SquadRolesSaveParams = lazyZodSchema(() =>
  z.union([
    z.object({ role: SquadRoleProfileInputSchema }).strict(),
    SquadRoleProfileInputSchema.transform((role) => ({ role }))
  ])
)

export const SquadRolesDeleteParams = lazyZodSchema(() =>
  z
    .object({
      id: SquadRoleIdSchema
    })
    .strict()
)

export const SquadProposalApplyParams = lazyZodSchema(() =>
  z
    .object({
      proposal: SquadProposalSchema
    })
    .strict()
)

export const SquadManagerStatusParams = lazyZodSchema(emptyParams)
export const SquadManagerHistoryParams = lazyZodSchema(emptyParams)
export const SquadManagerFollowParams = lazyZodSchema(emptyParams)
export const SquadManagerStopParams = lazyZodSchema(emptyParams)

export const SquadManagerResetParams = lazyZodSchema(() =>
  z
    .object({
      agent: z.enum(BOT_AGENTS).optional(),
      launch: BotLaunchSchema.nullable().optional()
    })
    .strict()
    .optional()
)

export const SquadManagerSendParams = lazyZodSchema(() =>
  z
    .object({
      text: z.string().trim().min(1).max(8000),
      agent: z.enum(BOT_AGENTS).optional(),
      launch: BotLaunchSchema.nullable().optional()
    })
    .strict()
)

export type SquadRolesSaveParams = z.infer<typeof SquadRolesSaveParams>
export type SquadProposalApplyParams = z.infer<typeof SquadProposalApplyParams>
export type SquadManagerSendParams = z.infer<typeof SquadManagerSendParams>
export type SquadManagerResetParams = z.infer<typeof SquadManagerResetParams>

export { SquadRoleProfileSchema, SquadRoleProfileInputSchema, SquadRoleIdSchema }
