import * as z from 'zod'

export const SquadWriteLockStatusParams = z.object({
  repoPath: z.string().trim().min(1)
})

export const SquadTempWorktreeCreateParams = z.object({
  repoPath: z.string().trim().min(1),
  botId: z.string().trim().min(1),
  taskId: z.string().trim().min(1),
  baseBranch: z.string().trim().min(1).optional()
})

export const SquadTempWorktreeListParams = z
  .object({
    repoPath: z.string().trim().min(1).optional()
  })
  .optional()

export const SquadTempWorktreeHandleParams = z.object({
  worktreePath: z.string().trim().min(1)
})

export const SquadHandoffValidateParams = z.object({
  text: z.string()
})

export const SquadHandoffResetCircuitBreakerParams = z.object({
  groupId: z.string().trim().min(1),
  rootRequestId: z.string().trim().min(1)
})
