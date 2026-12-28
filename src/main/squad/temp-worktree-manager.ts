// Separate copies of a project for bots that change code at the same time: made under
// `<repo>/.squad/worktrees`, merged back one at a time. Git itself holds what each copy is for, so
// they outlive a restart, and nothing here switches a branch or drops work that is not merged.
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import type { GitWorktreeInfo } from '../../shared/worktree/types'
import { gitExecFileAsync } from '../git/command-runner/git-exec-file'
import { areWorktreePathsEqual } from '../git/worktrees/catalog/worktree-path-comparison'
import { listWorktreesStrict } from '../git/worktrees/catalog/worktree-listing'
import {
  removeMissingWorktreeRegistration,
  removeWorktree
} from '../git/worktrees/removal/worktree-removal'
import { resolveWorktreeAddTimeoutMs } from '../git/worktrees/worktree-operation-options'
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

/** `uncommitted`: changes are not committed yet. `empty`: nothing was committed. `conflict`: both
 *  sides changed the same lines. `blocked`: the target's own folder can't take it now. */
export type MergeRefusal = 'uncommitted' | 'empty' | 'conflict' | 'blocked'

export type MergeAndCleanupResult =
  | { merged: true; targetBranch: string; cleaned: boolean; message?: string }
  | {
      merged: false
      reason: MergeRefusal
      conflict: boolean
      message: string
      worktreePath: string
      tempBranch: string
    }

const BRANCH_PREFIX = 'squad/tmp/'
const EXCLUDE_LINE = '/.squad/worktrees/'

function sanitizeSegment(value: string): string {
  return (
    value
      .toLowerCase()
      .replace(/[^a-z0-9._-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'task'
  )
}

/** Checkouts and merges write as many files as a new worktree does. */
async function git(
  cwd: string,
  args: string[],
  timeout = resolveWorktreeAddTimeoutMs()
): Promise<string> {
  const { stdout } = await gitExecFileAsync(args, { cwd, timeout })
  return stdout.trim()
}

/** Null when git says no, as it does for a key or ref that is not there. */
const gitOrNull = (cwd: string, args: string[]): Promise<string | null> =>
  git(cwd, args).catch(() => null)

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

const branchOf = (worktree: Pick<GitWorktreeInfo, 'branch'>): string =>
  worktree.branch.replace(/^refs\/heads\//, '')

/** The copies live in the project's folder; its own `git status` and `git add .` must not see them. */
async function hideCopies(repoPath: string): Promise<void> {
  const file = resolve(repoPath, await git(repoPath, ['rev-parse', '--git-path', 'info/exclude']))
  const text = await readFile(file, 'utf8').catch(() => '')
  if (text.split(/\r?\n/).includes(EXCLUDE_LINE)) {
    return
  }
  await mkdir(dirname(file), { recursive: true })
  await writeFile(file, `${text}${text && !text.endsWith('\n') ? '\n' : ''}${EXCLUDE_LINE}\n`)
}

export class TempWorktreeManager {
  constructor(private readonly lockQueue: RepoWriteLockQueue = sharedRepoWriteLockQueue) {}

  async create(params: {
    repoPath: string
    botId: string
    taskId: string
    baseBranch?: string
  }): Promise<TempWorktreeHandle> {
    const from = resolve(params.repoPath)
    const targetBranch =
      params.baseBranch ?? (await gitOrNull(from, ['symbolic-ref', '--quiet', '--short', 'HEAD']))
    if (!targetBranch) {
      throw new Error('项目现在不在任何分支上，请用 --base-branch 指定要合回的分支')
    }
    if (!(await gitOrNull(from, ['show-ref', '--verify', `refs/heads/${targetBranch}`]))) {
      throw new Error(`本地没有分支 ${targetBranch}，或者它还没有任何提交`)
    }
    const [main] = await listWorktreesStrict(from)
    const repoPath = resolve(
      main && !main.isBare ? main.path : await git(from, ['rev-parse', '--show-toplevel'])
    )
    const { botId, taskId } = params
    return this.lockQueue.withWriteLock(repoPath, { botId, taskId }, async () => {
      const createdAt = Date.now()
      const slug = `${sanitizeSegment(botId)}-${sanitizeSegment(taskId)}-${createdAt.toString(36)}`
      const tempBranch = `${BRANCH_PREFIX}${slug}`
      const worktreePath = join(repoPath, '.squad', 'worktrees', slug)
      await hideCopies(repoPath)
      await mkdir(dirname(worktreePath), { recursive: true })
      const start = `refs/heads/${targetBranch}`
      await git(repoPath, ['worktree', 'add', '-b', tempBranch, worktreePath, start])
      const facts = { target: targetBranch, bot: botId, task: taskId, created: String(createdAt) }
      for (const [key, value] of Object.entries(facts)) {
        await git(repoPath, ['config', '--local', `branch.${tempBranch}.squad-${key}`, value])
      }
      return { repoPath, worktreePath, tempBranch, targetBranch, botId, taskId, createdAt }
    })
  }

  /** The copies of this project, whichever run of Squad made them. */
  async list(repoPath: string): Promise<TempWorktreeHandle[]> {
    const worktrees = await listWorktreesStrict(resolve(repoPath))
    const handles = await Promise.all(
      worktrees
        .filter((worktree) => branchOf(worktree).startsWith(BRANCH_PREFIX))
        .map((worktree) => this.read(resolve(worktrees[0].path), worktree))
    )
    return handles.flatMap((handle) => handle ?? [])
  }

  /** The copy at this path; throws when there is none. */
  async find(worktreePath: string): Promise<TempWorktreeHandle> {
    const path = resolve(worktreePath)
    // `<repo>/.squad/worktrees/<name>`: the project is found even when the copy's folder is gone.
    const handles = await this.list(resolve(path, '..', '..', '..')).catch(() => [])
    const handle = handles.find((entry) => areWorktreePathsEqual(entry.worktreePath, path))
    if (!handle) {
      throw new Error(`没有找到临时副本：${path}`)
    }
    return handle
  }

  private async read(
    repoPath: string,
    worktree: GitWorktreeInfo
  ): Promise<TempWorktreeHandle | null> {
    const tempBranch = branchOf(worktree)
    const fact = (key: string) =>
      gitOrNull(repoPath, ['config', '--local', '--get', `branch.${tempBranch}.squad-${key}`])
    const [targetBranch, botId, taskId, createdAt] = await Promise.all([
      fact('target'),
      fact('bot'),
      fact('task'),
      fact('created')
    ])
    return targetBranch
      ? {
          repoPath,
          worktreePath: resolve(worktree.path),
          tempBranch,
          targetBranch,
          botId: botId ?? '',
          taskId: taskId ?? '',
          createdAt: Number(createdAt) || 0
        }
      : null
  }

  /** Merges inside the copy, so a conflict never reaches the target's own folder, then moves the
   *  target to the result. Anything short of merged leaves the copy as it was. */
  async mergeBackAndCleanup(handle: TempWorktreeHandle): Promise<MergeAndCleanupResult> {
    const { repoPath, worktreePath, tempBranch, targetBranch, botId, taskId } = handle
    const target = `refs/heads/${targetBranch}`
    const refuse = (reason: MergeRefusal, message: string): MergeAndCleanupResult => ({
      merged: false,
      reason,
      conflict: reason === 'conflict',
      message,
      worktreePath,
      tempBranch
    })
    return this.lockQueue.withWriteLock(repoPath, { botId, taskId }, async () => {
      if (await git(worktreePath, ['status', '--porcelain'])) {
        return refuse('uncommitted', '副本里还有没提交的改动。请先在副本里提交，再重新合并')
      }
      const targetHead = await git(repoPath, ['rev-parse', '--verify', target])
      if (
        (await git(repoPath, ['rev-list', '--count', `${target}..refs/heads/${tempBranch}`])) ===
        '0'
      ) {
        return refuse(
          'empty',
          '副本里没有新的提交，没有内容可以合并。如果改动写在了别处请检查；确实不需要这个副本时，用 cleanup 删除'
        )
      }
      const merged = await this.mergeInCopy(handle, targetHead)
      if (!merged) {
        return refuse(
          'conflict',
          `和 ${targetBranch} 有冲突，已撤销这次合并，两边都没有变。请在副本里执行 git merge ${targetBranch}，解决冲突并提交，再重新合并`
        )
      }
      const checkout = (await listWorktreesStrict(repoPath)).find(
        (worktree) => worktree.branch === target
      )
      try {
        await (checkout
          ? git(checkout.path, ['merge', '--ff-only', merged])
          : git(repoPath, ['update-ref', target, merged, targetHead]))
      } catch (error) {
        return refuse(
          'blocked',
          `${targetBranch} 所在的文件夹现在不能接收合并，多半是那里有没提交的改动会被覆盖。副本和那边的改动都没有动：${errorText(error)}`
        )
      }
      try {
        await removeWorktree(repoPath, worktreePath, false, { deleteBranch: false })
        await this.dropBranch(handle)
      } catch (error) {
        return {
          merged: true,
          targetBranch,
          cleaned: false,
          message: `已合并，但副本没能删除，可以稍后用 cleanup 删除：${errorText(error)}`
        }
      }
      return { merged: true, targetBranch, cleaned: true }
    })
  }

  /** The merge commit, or null on a conflict. The copy is back on its own branch either way. */
  private async mergeInCopy(
    { worktreePath, tempBranch, botId, taskId }: TempWorktreeHandle,
    targetHead: string
  ): Promise<string | null> {
    await git(worktreePath, ['checkout', '--quiet', '--detach', targetHead])
    try {
      const message = `chore(squad): merge ${botId}/${taskId} from temp worktree`
      const conflicted = await git(worktreePath, ['merge', '--no-ff', tempBranch, '-m', message])
        .then(() => false)
        .catch(async (error: unknown) => {
          if (await gitOrNull(worktreePath, ['diff', '--name-only', '--diff-filter=U'])) {
            return true
          }
          throw error
        })
      return conflicted ? null : await git(worktreePath, ['rev-parse', 'HEAD'])
    } finally {
      // Fails harmlessly when no merge is under way.
      await gitOrNull(worktreePath, ['merge', '--abort'])
      await git(worktreePath, ['checkout', '--quiet', tempBranch])
    }
  }

  /** Throws the copy and its commits away; for work its owner gave up. */
  async cleanup(handle: TempWorktreeHandle): Promise<void> {
    const { repoPath, worktreePath, botId, taskId } = handle
    await this.lockQueue.withWriteLock(repoPath, { botId, taskId }, async () => {
      await removeWorktree(repoPath, worktreePath, true, { deleteBranch: false }).catch(
        (error: unknown) =>
          removeMissingWorktreeRegistration(repoPath, worktreePath).catch(() => {
            throw error
          })
      )
      await this.dropBranch(handle)
    })
  }

  private async dropBranch({ repoPath, tempBranch }: TempWorktreeHandle): Promise<void> {
    await git(repoPath, ['branch', '-D', tempBranch])
  }
}

export const sharedTempWorktreeManager = new TempWorktreeManager()
