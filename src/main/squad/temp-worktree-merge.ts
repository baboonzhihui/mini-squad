// How a copy's commits reach their branch: tried inside the copy, then the branch only moves forward.
// Callers hold the project's write lock.
import { listWorktreesStrict } from '../git/worktrees/catalog/worktree-listing'
import {
  dropFact,
  git,
  gitOrNull,
  readFacts,
  writeFacts,
  type TempWorktreeHandle
} from './temp-worktree-records'

/** `uncommitted`: changes are not committed yet. `empty`: nothing was committed. `conflict`: both
 *  sides changed the same lines. `blocked`: the target's own folder can't take it now. `branch`: the
 *  copy is on some other branch. */
export type MergeRefusal = 'uncommitted' | 'empty' | 'conflict' | 'blocked' | 'branch'

export type MergeRefused = {
  merged: false
  reason: MergeRefusal
  conflict: boolean
  message: string
  worktreePath: string
  tempBranch: string
}

export type MergeResult = { merged: true; targetBranch: string } | MergeRefused

const errorText = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

function refused(handle: TempWorktreeHandle, reason: MergeRefusal, message: string): MergeRefused {
  const { worktreePath, tempBranch } = handle
  return {
    merged: false,
    reason,
    conflict: reason === 'conflict',
    message,
    worktreePath,
    tempBranch
  }
}

/** Why the copy itself is not ready to merge; null when it is. */
export async function mergeRefusalOf(handle: TempWorktreeHandle): Promise<MergeRefused | null> {
  const { repoPath, worktreePath, tempBranch, targetBranch } = handle
  const head = await gitOrNull(worktreePath, ['symbolic-ref', '--quiet', '--short', 'HEAD'])
  if (head !== tempBranch) {
    return refused(
      handle,
      'branch',
      `副本现在不在自己的分支上（${head ?? '没有分支'}）。请先切回 ${tempBranch}，把要合并的提交放到这条分支上，再重新合并`
    )
  }
  if (await git(worktreePath, ['status', '--porcelain'])) {
    return refused(handle, 'uncommitted', '副本里还有没提交的改动。请先在副本里提交，再重新合并')
  }
  const range = `refs/heads/${targetBranch}..refs/heads/${tempBranch}`
  return (await git(repoPath, ['rev-list', '--count', range])) === '0'
    ? refused(
        handle,
        'empty',
        '副本里没有新的提交，没有内容可以合并。如果改动写在了别处请检查；确实不需要这个副本时，用 cleanup 删除'
      )
    : null
}

/** Merges inside the copy, so a conflict never reaches the target's own folder, then moves the
 *  target to the result. Anything short of merged leaves the copy as it was. */
export async function mergeCopy(handle: TempWorktreeHandle): Promise<MergeResult> {
  const { repoPath, targetBranch } = handle
  const target = `refs/heads/${targetBranch}`
  await settleInterruptedMerge(handle)
  const refusal = await mergeRefusalOf(handle)
  if (refusal) {
    return refusal
  }
  const refuse = (reason: MergeRefusal, message: string) => refused(handle, reason, message)
  const targetHead = await git(repoPath, ['rev-parse', '--verify', target])
  const merged = await mergeInCopy(handle, targetHead)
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
      ? git(checkout.path, ['merge', '--ff-only', '--no-overwrite-ignore', merged])
      : git(repoPath, ['update-ref', target, merged, targetHead]))
  } catch (error) {
    return refuse(
      'blocked',
      `${targetBranch} 所在的文件夹现在不能接收合并，多半是那里有没提交的改动会被覆盖。副本和那边的改动都没有动：${errorText(error)}`
    )
  }
  return { merged: true, targetBranch }
}

/** The merge commit, or null on a conflict. The copy is back on its own branch either way. */
async function mergeInCopy(
  { repoPath, worktreePath, tempBranch, botId, taskId }: TempWorktreeHandle,
  targetHead: string
): Promise<string | null> {
  // Off its branch from here on: a restart finds the copy, and what to undo, by
  await writeFacts(repoPath, tempBranch, { path: worktreePath, merging: targetHead })
  try {
    await git(worktreePath, [
      'checkout',
      '--quiet',
      '--no-overwrite-ignore',
      '--detach',
      targetHead
    ])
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
    await backOnBranch({ repoPath, worktreePath, tempBranch })
  }
}

async function backOnBranch({
  repoPath,
  worktreePath,
  tempBranch
}: Pick<TempWorktreeHandle, 'repoPath' | 'worktreePath' | 'tempBranch'>): Promise<void> {
  // Fails harmlessly when no merge is under way.
  await gitOrNull(worktreePath, ['merge', '--abort'])
  await git(worktreePath, ['checkout', '--quiet', '--no-overwrite-ignore', tempBranch])
  await dropFact(repoPath, tempBranch, 'merging')
}

/** Undoes a merge a restart cut short: the copy held only committed work when it began. */
export async function settleInterruptedMerge(handle: TempWorktreeHandle): Promise<void> {
  if ((await readFacts(handle.repoPath)).get(handle.tempBranch)?.merging) {
    await backOnBranch(handle)
  }
}

export async function catchUpCopy(handle: TempWorktreeHandle): Promise<void> {
  await settleInterruptedMerge(handle)
  const { worktreePath, tempBranch, targetBranch } = handle
  const head = await gitOrNull(worktreePath, ['symbolic-ref', '--quiet', '--short', 'HEAD'])
  if (head === tempBranch && !(await git(worktreePath, ['status', '--porcelain']))) {
    // Refused, and nothing moves, when the copy has commits of its own.
    const target = `refs/heads/${targetBranch}`
    await gitOrNull(worktreePath, ['merge', '--ff-only', '--no-overwrite-ignore', target])
  }
}
