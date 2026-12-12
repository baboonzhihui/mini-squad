import * as z from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'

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
    rootRequestId: z.string().trim().min(1)
  })
)

export const SquadHandoffStatusParams = lazyZodSchema(() =>
  z.object({
    groupId: z.string().trim().min(1)
  })
)
