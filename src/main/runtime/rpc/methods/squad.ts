import * as z from 'zod'
import { resolve } from 'node:path'
import { parseSquadHandoffFromText } from '../../../../shared/squad/handoff-protocol'
import { resetGroupHandoffCircuitBreaker } from '../../../bots/bot-group-mention-handoffs'
import { sharedRepoWriteLockQueue } from '../../../squad/write-lock-queue'
import {
  sharedTempWorktreeManager,
  type TempWorktreeHandle
} from '../../../squad/temp-worktree-manager'
import { defineMethod } from '../core'

const activeTempWorktrees = new Map<string, TempWorktreeHandle>()

const WriteLockStatusParams = z.object({
  repoPath: z.string().trim().min(1)
})

const TempWorktreeCreateParams = z.object({
  repoPath: z.string().trim().min(1),
  botId: z.string().trim().min(1),
  taskId: z.string().trim().min(1),
  baseBranch: z.string().trim().min(1).optional()
})

const TempWorktreeListParams = z
  .object({
    repoPath: z.string().trim().min(1).optional()
  })
  .optional()

const TempWorktreeHandleParams = z.object({
  worktreePath: z.string().trim().min(1)
})

const HandoffValidateParams = z.object({
  text: z.string()
})

const HandoffResetCircuitBreakerParams = z.object({
  groupId: z.string().trim().min(1),
  rootRequestId: z.string().trim().min(1)
})

export const SQUAD_METHODS = [
  defineMethod({
    name: 'squad.writeLock.status',
    permission: 'workspace',
    share: 'not-shared',
    params: WriteLockStatusParams,
    handler: (params) => ({
      snapshot: sharedRepoWriteLockQueue.snapshot(params.repoPath)
    })
  }),
  defineMethod({
    name: 'squad.tempWorktree.create',
    permission: 'workspace',
    share: 'not-shared',
    params: TempWorktreeCreateParams,
    handler: async (params) => {
      const handle = await sharedTempWorktreeManager.create(params)
      activeTempWorktrees.set(handle.worktreePath, handle)
      return { handle }
    }
  }),
  defineMethod({
    name: 'squad.tempWorktree.list',
    permission: 'workspace',
    share: 'not-shared',
    params: TempWorktreeListParams,
    handler: (params) => {
      const filterRepo = params?.repoPath ? resolve(params.repoPath) : null
      const handles = [...activeTempWorktrees.values()].filter(
        (entry) => filterRepo === null || entry.repoPath === filterRepo
      )
      return { handles }
    }
  }),
  defineMethod({
    name: 'squad.tempWorktree.mergeAndCleanup',
    permission: 'workspace',
    share: 'not-shared',
    params: TempWorktreeHandleParams,
    handler: async (params) => {
      const key = resolve(params.worktreePath)
      const handle = activeTempWorktrees.get(key)
      if (!handle) {
        throw new Error(`未找到活动临时 worktree：${key}`)
      }
      const result = await sharedTempWorktreeManager.mergeBackAndCleanup(handle)
      if (result.merged) {
        activeTempWorktrees.delete(key)
      }
      return { result }
    }
  }),
  defineMethod({
    name: 'squad.tempWorktree.cleanup',
    permission: 'workspace',
    share: 'not-shared',
    params: TempWorktreeHandleParams,
    handler: async (params) => {
      const key = resolve(params.worktreePath)
      const handle = activeTempWorktrees.get(key)
      if (!handle) {
        throw new Error(`未找到活动临时 worktree：${key}`)
      }
      await sharedTempWorktreeManager.cleanup(handle)
      activeTempWorktrees.delete(key)
      return { cleaned: true }
    }
  }),
  defineMethod({
    name: 'squad.handoff.validate',
    permission: 'workspace',
    share: 'not-shared',
    params: HandoffValidateParams,
    handler: (params) => parseSquadHandoffFromText(params.text)
  }),
  defineMethod({
    name: 'squad.handoff.resetCircuitBreaker',
    permission: 'workspace',
    share: 'not-shared',
    params: HandoffResetCircuitBreakerParams,
    handler: (params) => {
      resetGroupHandoffCircuitBreaker(params.groupId, params.rootRequestId)
      return { ok: true }
    }
  })
]
