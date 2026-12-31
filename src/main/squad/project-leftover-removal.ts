// Every permanent delete the cleanup page can ask for. Each reads again what would be lost, holding
// the project's lock, and refuses when that is more than its owner was shown.
import { resolve } from 'node:path'
import {
  isLongLivedBranchName,
  losesMoreThanSeen,
  type CleanupRemoval,
  type CleanupRemovalRefusal,
  type CleanupSeen
} from '../../shared/squad/cleanup-overview'
import { errorMessage } from '../../shared/errors/error-message'
import { isSquadCopyPath } from '../../shared/worktree/visibility/squad-copies'
import type { GitWorktreeInfo } from '../../shared/worktree/types'
import { gitExecFileAsync } from '../git/command-runner/git-exec-file'
import { areWorktreePathsEqual } from '../git/worktrees/catalog/worktree-path-comparison'
import { listWorktreesStrict } from '../git/worktrees/catalog/worktree-listing'
import { isProtectedDefaultBranch } from '../git/worktrees/removal/verified-merged-branch-guard'
import {
  removeMissingWorktreeRegistration,
  removeWorktree
} from '../git/worktrees/removal/worktree-removal'
import { isWorktreePathMissing } from '../workspaces/removal/worktree-removal-safety'
import { readCheckout, readCommits, readProjectBase } from './project-leftovers'
import { settleInterruptedMerge } from './temp-worktree-merge'
import { branchOf, git, type TempWorktreeHandle } from './temp-worktree-records'
import { sharedRepoWriteLockQueue, type RepoWriteLockQueue } from './write-lock-queue'

const HOLDER = { botId: 'owner', taskId: 'cleanup' }

const refuse = (reason: CleanupRemovalRefusal, detail?: string): CleanupRemoval => ({
  removed: false,
  reason,
  ...(detail ? { detail } : {})
})

const refHead = (root: string, branch: string): Promise<string | null> =>
  git(root, ['rev-parse', '--verify', `refs/heads/${branch}`]).catch(() => null)

async function isLongLived(root: string, branch: string): Promise<boolean> {
  const base = await readProjectBase(root)
  return (
    isLongLivedBranchName(branch) ||
    branch === base?.target ||
    isProtectedDefaultBranch(root, branch, (args, cwd) => gitExecFileAsync(args, { cwd }))
  )
}

export class ProjectLeftoverRemoval {
  constructor(private readonly locks: RepoWriteLockQueue = sharedRepoWriteLockQueue) {}

  private async inProject(
    repoPath: string,
    work: (root: string, worktrees: GitWorktreeInfo[]) => Promise<CleanupRemoval>
  ): Promise<CleanupRemoval> {
    try {
      const [main] = await listWorktreesStrict(resolve(repoPath))
      const root = resolve(main?.path ?? repoPath)
      return await this.locks.withWriteLock(root, HOLDER, async () =>
        work(root, await listWorktreesStrict(root))
      )
    } catch (error) {
      return refuse('failed', errorMessage(error))
    }
  }

  /** `discard`: its owner agreed to lose the commits it was shown to hold. */
  branch(
    repoPath: string,
    { name, head, discard }: { name: string; head: string; discard: boolean }
  ): Promise<CleanupRemoval> {
    return this.inProject(repoPath, async (root, worktrees) => {
      if (await isLongLived(root, name)) {
        return refuse('long-lived')
      }
      if (worktrees.some((worktree) => branchOf(worktree) === name)) {
        return refuse('in-use')
      }
      const now = await refHead(root, name)
      if (now !== head) {
        return refuse(now === null ? 'gone' : 'changed')
      }
      if (!discard) {
        const base = await readProjectBase(root)
        const { unmerged } = await readCommits(root, head, name, base?.refs ?? null)
        if (unmerged !== 0) {
          return refuse('unsaved')
        }
      }
      // Not `update-ref`: git itself also refuses a branch that a rebase somewhere is on.
      await git(root, ['branch', '-D', '--', name])
      return { removed: true }
    })
  }

  /** A worktree another tool made. Its commits are never lost: a branch not merged stays. */
  worktree(
    repoPath: string,
    { path, seen, discard }: { path: string; seen: CleanupSeen; discard: boolean }
  ): Promise<CleanupRemoval> {
    return this.inProject(repoPath, async (root, worktrees) => {
      const found = worktrees.find((worktree) => areWorktreePathsEqual(worktree.path, path))
      if (!found) {
        return refuse('gone')
      }
      if (found.isMainWorktree || isSquadCopyPath(found.path)) {
        return refuse('in-use')
      }
      if (found.locked) {
        return refuse('locked')
      }
      const branch = branchOf(found) || null
      const checkout = await readCheckout(root, found.path, branch)
      if (losesMoreThanSeen(seen, { head: found.head, checkout })) {
        return refuse('changed')
      }
      const saved =
        checkout.state === 'read' && checkout.uncommitted === 0 && checkout.localFiles === 0
      if (!saved && !discard) {
        return refuse('unsaved')
      }
      const base = await readProjectBase(root)
      if (!branch && !discard && (await isWorktreePathMissing(found.path))) {
        // With its folder gone, only its registration still holds commits made on no branch.
        const { onlyHere } = await readCommits(root, found.head, null, base?.refs ?? null)
        if (onlyHere > 0) {
          return refuse('unsaved')
        }
      }
      const parkedOn = await dropFolder(root, found.path, !saved)
      if (!branch) {
        return { removed: true, ...(parkedOn ? { keptBranch: parkedOn } : {}) }
      }
      const { unmerged } = await readCommits(root, found.head, branch, base?.refs ?? null)
      if (unmerged !== 0 || (await isLongLived(root, branch))) {
        return { removed: true, keptBranch: branch }
      }
      await git(root, ['branch', '-D', '--', branch])
      return { removed: true }
    })
  }

  /** A copy Squad made, with its branch and every commit on it. */
  copy(handle: TempWorktreeHandle, seen: CleanupSeen): Promise<CleanupRemoval> {
    return this.inProject(handle.repoPath, async (root) => {
      const { worktreePath, tempBranch } = handle
      await settleInterruptedMerge(handle)
      const head = await refHead(root, tempBranch)
      if (head === null) {
        return refuse('gone')
      }
      const checkout = await readCheckout(root, worktreePath, tempBranch)
      if (losesMoreThanSeen(seen, { head, checkout })) {
        return refuse('changed')
      }
      await dropFolder(root, worktreePath, true)
      await git(root, ['branch', '-D', '--', tempBranch])
      return { removed: true }
    })
  }
}

/** Returns the branch that commits made on no branch were put on, if any. */
async function dropFolder(root: string, path: string, force: boolean): Promise<string | undefined> {
  if (await isWorktreePathMissing(path)) {
    await removeMissingWorktreeRegistration(root, path)
    return undefined
  }
  const { preservedBranch } = await removeWorktree(root, path, force, { deleteBranch: false })
  return preservedBranch?.branchName
}

export const projectLeftoverRemoval = new ProjectLeftoverRemoval()
