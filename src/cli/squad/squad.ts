import { resolve } from 'node:path'
import type { CommandHandler } from '../dispatch/dispatch'
import { getOptionalStringFlag, getRequiredStringFlag } from '../arguments/flags'
import { printResult } from '../output/command-result-output'

type TempWorktreeHandle = {
  repoPath: string
  baseBranch: string
  branchName: string
  worktreePath: string
  botId: string
  taskId: string
  createdAt: number
}

type MergeAndCleanupResult = {
  merged: boolean
  targetBranch: string
  cleaned: boolean
  error?: string
}

export const SQUAD_HANDLERS: Record<string, CommandHandler> = {
  'squad worktree create': async ({ flags, client, cwd, json }) => {
    const repoPath = resolve(getOptionalStringFlag(flags, 'repo') ?? cwd)
    const botId = getRequiredStringFlag(flags, 'bot')
    const taskId = getRequiredStringFlag(flags, 'task')
    const baseBranch = getOptionalStringFlag(flags, 'base-branch')
    const response = await client.call<{ handle: TempWorktreeHandle }>('squad.tempWorktree.create', {
      repoPath,
      botId,
      taskId,
      ...(baseBranch ? { baseBranch } : {})
    })
    printResult(
      response,
      json,
      ({ handle }) =>
        `Created temporary worktree\n  path: ${handle.worktreePath}\n  branch: ${handle.branchName}\n  base: ${handle.baseBranch}\n`
    )
  },
  'squad worktree list': async ({ flags, client, json }) => {
    const repo = getOptionalStringFlag(flags, 'repo')
    const response = await client.call<{ handles: TempWorktreeHandle[] }>(
      'squad.tempWorktree.list',
      repo ? { repoPath: resolve(repo) } : {}
    )
    printResult(response, json, ({ handles }) =>
      handles.length === 0
        ? 'No active temporary squad worktrees.\n'
        : `${handles
            .map(
              (entry) =>
                `${entry.branchName}\t${entry.worktreePath}\t(bot=${entry.botId}, task=${entry.taskId}, base=${entry.baseBranch})`
            )
            .join('\n')}\n`
    )
  },
  'squad worktree merge': async ({ flags, client, json }) => {
    const worktreePath = resolve(getRequiredStringFlag(flags, 'path'))
    const response = await client.call<{ result: MergeAndCleanupResult }>(
      'squad.tempWorktree.mergeAndCleanup',
      { worktreePath }
    )
    printResult(response, json, ({ result }) =>
      result.merged
        ? `Merged into ${result.targetBranch} and cleaned up ${worktreePath}.\n`
        : `Merge failed for ${worktreePath} (target ${result.targetBranch}): ${result.error ?? 'unknown error'}\n`
    )
  },
  'squad worktree cleanup': async ({ flags, client, json }) => {
    const worktreePath = resolve(getRequiredStringFlag(flags, 'path'))
    const response = await client.call<{ cleaned: boolean }>('squad.tempWorktree.cleanup', {
      worktreePath
    })
    printResult(response, json, () => `Cleaned up temporary worktree ${worktreePath}.\n`)
  }
}
