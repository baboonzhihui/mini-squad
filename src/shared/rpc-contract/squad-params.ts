import * as z from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import { BOT_AGENTS } from '../bot-types'
import { AGENT_SESSION_MESSAGE_IMAGE_MAX_COUNT } from '../agent-session/agent-session-attachments'
import { BotLaunchSchema } from '../bots/bot-launch'
import { BotNameSchema } from '../bots/bot-record-schemas'
import { SQUAD_SOUL_MAX_LENGTH, SquadBotOperationsSchema } from '../bots/squad-bot-action'
import { SquadProposalSchema } from '../bots/squad-proposal'
import { SettableBotAvatar } from './bot-avatar-params'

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

/** Sent from a group member's own chat, which says which group it is for. */
export const SquadRoomParams = lazyZodSchema(() =>
  z.object({
    callerSessionId: z.string().min(1).optional(),
    check: z
      .object({
        head: z.string().regex(/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/),
        result: z.enum(['passed', 'failed', 'skipped'])
      })
      .optional()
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

/** `soulBases`: each changed bot's SOUL.md as the owner saw it on the card, by bot id. */
export const SquadBotsApplyParams = lazyZodSchema(() =>
  z.object({
    operations: SquadBotOperationsSchema,
    soulBases: z.record(z.string(), z.string().max(SQUAD_SOUL_MAX_LENGTH * 10)).default({})
  })
)
export const SquadBotsAddCommonParams = lazyZodSchema(emptyParams)
export const SquadGroupsStatusParams = lazyZodSchema(emptyParams)
export const SquadClaudeServiceParams = lazyZodSchema(emptyParams)

export const SquadProposalApplyParams = lazyZodSchema(() =>
  z
    .object({
      proposal: SquadProposalSchema
    })
    .strict()
)

export const SquadManagerProfileParams = lazyZodSchema(emptyParams)
export const SquadManagerUpdateParams = lazyZodSchema(() =>
  z.object({ name: BotNameSchema.optional(), avatar: SettableBotAvatar.optional() })
)
export const SquadManagerStatusParams = lazyZodSchema(emptyParams)
export const SquadManagerHistoryParams = lazyZodSchema(emptyParams)
export const SquadManagerFollowParams = lazyZodSchema(emptyParams)
export const SquadManagerStopParams = lazyZodSchema(emptyParams)

export const SquadManagerSendParams = lazyZodSchema(() =>
  z
    .object({
      text: z.string().trim().max(8000),
      /** Attached images' paths, in the order the text names them. */
      images: z
        .array(z.string().min(1).max(4096))
        .max(AGENT_SESSION_MESSAGE_IMAGE_MAX_COUNT)
        .optional(),
      agent: z.enum(BOT_AGENTS).optional(),
      launch: BotLaunchSchema.nullable().optional()
    })
    .strict()
    .refine((message) => message.text !== '' || Boolean(message.images?.length), '消息不能为空')
)

export type SquadProposalApplyParams = z.infer<typeof SquadProposalApplyParams>
export type SquadManagerSendParams = z.infer<typeof SquadManagerSendParams>
