// Separate copies of a project for bots that change code at the same time: made under
// `<repo>/.squad/worktrees`, merged back one at a time. Git itself holds what each copy is for, so
// they outlive a restart, and nothing here switches a branch or drops work that is not merged.
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { areWorktreePathsEqual } from '../git/worktrees/catalog/worktree-path-comparison'
import { listWorktreesStrict } from '../git/worktrees/catalog/worktree-listing'
import {
  removeMissingWorktreeRegistration,
  removeWorktree
} from '../git/worktrees/removal/worktree-removal'
import { isWorktreePathMissing } from '../workspaces/removal/worktree-removal-safety'
import {
  hasLeftovers,
  readWorktreeLeftovers,
  type WorktreeLeftovers
} from './temp-worktree-leftovers'
import {
  catchUpCopy,
  mergeCopy,
  mergeRefusalOf,
  settleInterruptedMerge,
  type MergeRefused,
  type MergeResult
} from './temp-worktree-merge'
import {
  git,
  gitOrNull,
  readHandles,
  ROOM_BRANCH_PREFIX,
  TEMP_BRANCH_PREFIX,
  writeFacts,
  type TempWorktreeHandle
} from './temp-worktree-records'
import { sharedRepoWriteLockQueue, type RepoWriteLockQueue } from './write-lock-queue'

export type { TempWorktreeHandle } from './temp-worktree-records'

export type MergeAndCleanupResult =
  | { merged: true; targetBranch: string; cleaned: boolean; message?: string }
  | MergeRefused

/** Why a copy was kept: what is only there, or that it could not be told. */
export type CopyRemoval =
  | { removed: true }
  | { removed: false; left: WorktreeLeftovers }
  | { removed: false; error: string }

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

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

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

/** A group's copy is merged only with its owner's yes, and never thrown away. */
function assertNotGroupCopy({ groupId }: TempWorktreeHandle): void {
  if (groupId) {
    throw new Error(
      '这是群自己的那份代码，不能用这个命令合并或删除。请在群里用 merge_changes（或 orca squad room merge）合并'
    )
  }
}

export class TempWorktreeManager {
  constructor(private readonly lockQueue: RepoWriteLockQueue = sharedRepoWriteLockQueue) {}

  async create(params: {
    repoPath: string
    botId: string
    taskId: string
    baseBranch?: string
    /** Makes the group's one copy. */
    groupId?: string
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
    const { botId, taskId, groupId } = params
    return this.lockQueue.withWriteLock(repoPath, { botId, taskId }, async () => {
      const createdAt = Date.now()
      const stamp = createdAt.toString(36)
      const slug = groupId
        ? `room-${sanitizeSegment(groupId).slice(0, 8)}-${stamp}`
        : `${sanitizeSegment(botId)}-${sanitizeSegment(taskId)}-${stamp}`
      const tempBranch = groupId
        ? `${ROOM_BRANCH_PREFIX}${slug.slice('room-'.length)}`
        : `${TEMP_BRANCH_PREFIX}${slug}`
      const worktreePath = join(repoPath, '.squad', 'worktrees', slug)
      await hideCopies(repoPath)
      await mkdir(dirname(worktreePath), { recursive: true })
      // Written first, so a copy whose making was cut short is still known.
      await writeFacts(repoPath, tempBranch, {
        target: targetBranch,
        bot: botId,
        task: taskId,
        created: String(createdAt),
        path: worktreePath,
        ...(groupId ? { group: groupId } : {})
      })
      const start = `refs/heads/${targetBranch}`
      try {
        await git(repoPath, ['worktree', 'add', '-b', tempBranch, worktreePath, start])
      } catch (error) {
        await this.dropConfig(repoPath, tempBranch)
        throw error
      }
      return {
        repoPath,
        worktreePath,
        tempBranch,
        targetBranch,
        botId,
        taskId,
        createdAt,
        ...(groupId ? { groupId } : {})
      }
    })
  }

  /** The copies of this project, whichever run of Squad made them. */
  list(repoPath: string): Promise<TempWorktreeHandle[]> {
    return readHandles(repoPath)
  }

  /** The group's copy in this project; null when it has none. */
  async findOfGroup(repoPath: string, groupId: string): Promise<TempWorktreeHandle | null> {
    return (await this.list(repoPath)).find((handle) => handle.groupId === groupId) ?? null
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

  /** Merges, and leaves the copy on its branch at the merged result to go on from. */
  async mergeBack(handle: TempWorktreeHandle): Promise<MergeResult> {
    return this.locked(handle, async () => {
      const result = await mergeCopy(handle)
      if (result.merged) {
        await catchUpCopy(handle)
      }
      return result
    })
  }

  async mergeBackAndCleanup(handle: TempWorktreeHandle): Promise<MergeAndCleanupResult> {
    assertNotGroupCopy(handle)
    return this.locked(handle, async () => {
      const result = await mergeCopy(handle)
      if (!result.merged) {
        return result
      }
      const removal = await this.removeIfSavedLocked(handle)
      return removal.removed
        ? { ...result, cleaned: true }
        : {
            ...result,
            cleaned: false,
            message: `已合并，但副本没有删除：${
              'error' in removal
                ? removal.error
                : `里面还有只在这里的文件（${[...removal.left.uncommitted, ...removal.left.localFiles].slice(0, 5).join('、')}）`
            }。确认不需要后，用 cleanup 删除`
          }
    })
  }

  /** Checks the copy's branch out again when somebody deleted its folder. */
  async restoreFolder(handle: TempWorktreeHandle): Promise<void> {
    const { repoPath, worktreePath, tempBranch } = handle
    await this.locked(handle, async () => {
      if (await isWorktreePathMissing(worktreePath)) {
        await git(repoPath, ['worktree', 'add', '--force', worktreePath, tempBranch])
      }
    })
  }

  /** What a merge would refuse before trying, after undoing one a restart cut short. */
  async checkMerge(handle: TempWorktreeHandle): Promise<MergeRefused | null> {
    return this.locked(handle, async () => {
      await settleInterruptedMerge(handle)
      return mergeRefusalOf(handle)
    })
  }

  /** Brings a copy with nothing of its own up to its target, so new work starts from the newest code. */
  async catchUp(handle: TempWorktreeHandle): Promise<void> {
    await this.locked(handle, () => catchUpCopy(handle))
  }

  /** Deletes the copy and its branch only when nothing in them exists nowhere else. */
  async removeIfSaved(handle: TempWorktreeHandle): Promise<CopyRemoval> {
    return this.locked(handle, () => this.removeIfSavedLocked(handle))
  }

  private locked<T>(
    { repoPath, botId, taskId }: TempWorktreeHandle,
    work: () => Promise<T>
  ): Promise<T> {
    return this.lockQueue.withWriteLock(repoPath, { botId, taskId }, work)
  }

  private async removeIfSavedLocked(handle: TempWorktreeHandle): Promise<CopyRemoval> {
    const { repoPath, worktreePath, tempBranch } = handle
    try {
      await settleInterruptedMerge(handle)
      const ref = `refs/heads/${tempBranch}`
      const head = await git(repoPath, ['rev-parse', '--verify', ref])
      const left = await readWorktreeLeftovers(handle)
      if (hasLeftovers(left)) {
        return { removed: false, left }
      }
      await ((await isWorktreePathMissing(worktreePath))
        ? removeMissingWorktreeRegistration(repoPath, worktreePath)
        : removeWorktree(repoPath, worktreePath, false, { deleteBranch: false }))
      // Only at the commit just checked: one made since stays.
      await git(repoPath, ['update-ref', '-d', ref, head])
      await this.dropConfig(repoPath, tempBranch)
      return { removed: true }
    } catch (error) {
      return { removed: false, error: errorText(error) }
    }
  }

  /** Throws the copy and its commits away; for work its owner gave up. */
  async cleanup(handle: TempWorktreeHandle): Promise<void> {
    assertNotGroupCopy(handle)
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

  private async dropConfig(repoPath: string, branch: string): Promise<void> {
    await gitOrNull(repoPath, ['config', '--local', '--remove-section', `branch.${branch}`])
  }
}

export const sharedTempWorktreeManager = new TempWorktreeManager()
