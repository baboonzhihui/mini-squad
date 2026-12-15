import { runProcess } from '@orca/process-host'
import { mkdir, rm } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { sharedRepoWriteLockQueue, type RepoWriteLockQueue } from './write-lock-queue'

export type TempWorktreeHandle = {
  repoPath: string
  worktreePath: string
  tempBranch: string
  targetBranch: string
  botId: string
  taskId: string
  createdAt: number
}

export type MergeAndCleanupResult =
  | { merged: true; targetBranch: string; cleaned: true }
  | { merged: false; conflict: true; message: string; worktreePath: string; tempBranch: string }

function sanitizeSegment(value: string): string {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9._-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'task'
  )
}

async function git(cwd: string, args: string[]): Promise<string> {
  const result = await runProcess({
    program: 'git',
    args,
    cwd,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0' },
    timeoutMs: 60_000
  })
  if (result.code !== 0 || result.timedOut || result.signal) {
    throw new Error(result.stderr.trim() || result.stdout.trim() || 'git failed')
  }
  return result.stdout.trim()
}

/**
 * 自主临时 Worktree 管理器：
 * 默认项目群组直连当前分支；当 Bot 需要隔离并行修改或高风险实验时，
 * 可自主在 `<repo>/.squad/worktrees/<taskId>` 拉起临时 worktree，
 * 完成后在写锁保护下合并回目标分支并自动清理临时 worktree 与分支。
 */
export class TempWorktreeManager {
  constructor(private readonly lockQueue: RepoWriteLockQueue = sharedRepoWriteLockQueue) {}

  async create(params: {
    repoPath: string
    botId: string
    taskId: string
    baseBranch?: string
  }): Promise<TempWorktreeHandle> {
    const repoPath = resolve(params.repoPath)
    const targetBranch =
      params.baseBranch ?? (await git(repoPath, ['rev-parse', '--abbrev-ref', 'HEAD']))
    const slug = `${sanitizeSegment(params.botId)}-${sanitizeSegment(params.taskId)}-${Date.now().toString(36)}`
    const tempBranch = `squad/tmp/${slug}`
    const worktreesRoot = join(repoPath, '.squad', 'worktrees')
    const worktreePath = join(worktreesRoot, slug)

    await mkdir(worktreesRoot, { recursive: true })
    await git(repoPath, ['worktree', 'add', '-b', tempBranch, worktreePath, targetBranch])

    return {
      repoPath,
      worktreePath,
      tempBranch,
      targetBranch,
      botId: params.botId,
      taskId: params.taskId,
      createdAt: Date.now()
    }
  }

  /**
   * 在写锁保护下将临时 worktree 分支合回目标分支并清理临时目录与分支。
   * 如遇合并冲突，自动中止 merge 并保留临时 worktree 供人工或 Bot 解决冲突。
   */
  async mergeBackAndCleanup(handle: TempWorktreeHandle): Promise<MergeAndCleanupResult> {
    return this.lockQueue.withWriteLock(
      handle.repoPath,
      { botId: handle.botId, taskId: handle.taskId },
      async () => {
        const currentBranch = await git(handle.repoPath, ['rev-parse', '--abbrev-ref', 'HEAD'])
        if (currentBranch !== handle.targetBranch) {
          await git(handle.repoPath, ['checkout', handle.targetBranch])
        }
        try {
          await git(handle.repoPath, [
            'merge',
            '--no-ff',
            handle.tempBranch,
            '-m',
            `chore(squad): merge ${handle.botId}/${handle.taskId} from temp worktree`
          ])
        } catch (error) {
          await git(handle.repoPath, ['merge', '--abort']).catch(() => {})
          return {
            merged: false,
            conflict: true,
            message:
              error instanceof Error
                ? `合并回 ${handle.targetBranch} 时出现冲突，已自动中止合并并保留临时 worktree：${error.message}`
                : `合并回 ${handle.targetBranch} 时出现冲突，已自动中止合并。`,
            worktreePath: handle.worktreePath,
            tempBranch: handle.tempBranch
          }
        }
        await this.cleanup(handle)
        return { merged: true, targetBranch: handle.targetBranch, cleaned: true }
      }
    )
  }

  /** 强制清理临时 worktree 目录及临时分支（用于取消、失败或合并后收尾）。 */
  async cleanup(handle: TempWorktreeHandle): Promise<void> {
    await git(handle.repoPath, ['worktree', 'remove', '--force', handle.worktreePath]).catch(
      async () => {
        await rm(handle.worktreePath, { recursive: true, force: true })
      }
    )
    await git(handle.repoPath, ['worktree', 'prune']).catch(() => {})
    await git(handle.repoPath, ['branch', '-D', handle.tempBranch]).catch(() => {})
  }
}

export const sharedTempWorktreeManager = new TempWorktreeManager()
