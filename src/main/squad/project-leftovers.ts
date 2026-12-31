// What a project still holds that nobody works in: copies whose group is gone, worktrees other tools
// made, and branches no worktree is on. Reads only; what can't be read is said to be unknown.
import { resolve } from 'node:path'
import {
  cleanupToolOfPath,
  isLongLivedBranchName,
  type CleanupBranch,
  type CleanupCheckout,
  type CleanupCommits,
  type CleanupCopy,
  type CleanupProject,
  type CleanupWorktree
} from '../../shared/squad/cleanup-overview'
import { mapWithConcurrency } from '../../shared/concurrency/map-with-concurrency'
import { resolveDefaultBaseRefViaExec } from '../../shared/git/refs/git-default-base-ref'
import { isSquadCopyPath } from '../../shared/worktree/visibility/squad-copies'
import type { GitWorktreeInfo } from '../../shared/worktree/types'
import { gitExecFileAsync } from '../git/command-runner/git-exec-file'
import { localBranchHasNoUnmergedChanges } from '../git/refs/resolution/local-branch-merge-proof'
import { listWorktreesStrict } from '../git/worktrees/catalog/worktree-listing'
import { readCheckoutLeftovers } from './temp-worktree-leftovers'
import { branchOf, git, gitOrNull, readHandles } from './temp-worktree-records'

/** Each costs git a few reads, so a project with hundreds shows the oldest. */
export const MAX_LISTED_BRANCHES = 80
const READS_AT_ONCE = 3
const MAX_SUBJECTS = 10

export type ProjectBase = {
  /** Its short name, as shown. */
  target: string
  /** Where merged work may be: the branch here, and as last seen on the remote. */
  refs: string[]
}

export async function readProjectBase(repoPath: string): Promise<ProjectBase | null> {
  const found = await resolveDefaultBaseRefViaExec((args) =>
    gitExecFileAsync(args, { cwd: repoPath })
  )
  const target = found?.replace(/^refs\/heads\//, '').replace(/^origin\//, '')
  if (!target) {
    return null
  }
  const refs: string[] = []
  for (const ref of [`refs/heads/${target}`, `refs/remotes/origin/${target}`]) {
    if (await gitOrNull(repoPath, ['rev-parse', '--quiet', '--verify', ref])) {
      refs.push(ref)
    }
  }
  return refs.length > 0 ? { target, refs } : null
}

const count = async (repoPath: string, args: string[]): Promise<number> => {
  const value = Number(await git(repoPath, ['rev-list', '--count', ...args]))
  if (!Number.isInteger(value)) {
    throw new Error('Could not count commits.')
  }
  return value
}

/** `branch` null: `tip` is on no branch, and every branch counts as another place. */
export async function readCommits(
  repoPath: string,
  tip: string,
  branch: string | null,
  refs: readonly string[] | null
): Promise<CleanupCommits> {
  const others = branch === null ? [] : [`--exclude=${branch}`]
  const onlyHere = await count(repoPath, [tip, '--not', ...others, '--branches', '--remotes'])
  if (!refs) {
    return { unmerged: null, onlyHere }
  }
  const ahead = await count(repoPath, [tip, '--not', ...refs])
  // Squash and rebase merges leave the commits behind but nothing of their changes.
  const landed =
    ahead > 0 &&
    branch !== null &&
    (await localBranchHasNoUnmergedChanges({
      cwd: repoPath,
      branchName: branch,
      branchOid: tip,
      targetRefs: [...refs],
      refreshRemoteTargets: false
    }).catch(() => false))
  return landed ? { unmerged: 0, onlyHere: 0 } : { unmerged: ahead, onlyHere }
}

export async function readCheckout(
  repoPath: string,
  worktreePath: string,
  branch: string | null
): Promise<CleanupCheckout> {
  try {
    const left = await readCheckoutLeftovers({ repoPath, worktreePath, branch })
    return left.offBranch
      ? { state: 'unknown' }
      : {
          state: 'read',
          uncommitted: left.uncommitted.length,
          localFiles: left.localFiles.length
        }
  } catch {
    return { state: 'unknown' }
  }
}

/** Worktrees the sidebar already lists, or Squad manages, by path: `listed` and `managed`. */
export type KnownWorktrees = {
  isManaged: (path: string) => boolean
  isListed: (path: string) => boolean
}

export async function readProjectLeftovers(
  repoId: string,
  repoPath: string,
  known: KnownWorktrees,
  /** Groups there now, whose copies the page shows with them. */
  groupIds: ReadonlySet<string>
): Promise<CleanupProject> {
  const listed = await listWorktreesStrict(resolve(repoPath))
  const root = listed[0] ? resolve(listed[0].path) : resolve(repoPath)
  const base = await readProjectBase(root)
  const copies = await readCopies(root, groupIds)
  const worktrees = await mapWithConcurrency(
    listed.filter(
      (worktree) =>
        !worktree.isMainWorktree &&
        !worktree.isBare &&
        !isSquadCopyPath(worktree.path) &&
        !known.isManaged(worktree.path)
    ),
    READS_AT_ONCE,
    (worktree) => readWorktree(root, worktree, base, known)
  )
  return {
    repoId,
    target: base?.target ?? null,
    copies,
    worktrees,
    ...(await readBranches(root, base, listed))
  }
}

async function readCopies(root: string, groupIds: ReadonlySet<string>): Promise<CleanupCopy[]> {
  const handles = (await readHandles(root)).filter(
    ({ groupId }) => !groupId || !groupIds.has(groupId)
  )
  return mapWithConcurrency(handles, READS_AT_ONCE, async (handle) => {
    const { tempBranch, targetBranch, worktreePath, createdAt } = handle
    const head = await git(root, ['rev-parse', '--verify', `refs/heads/${tempBranch}`])
    return {
      path: worktreePath,
      branch: tempBranch,
      target: targetBranch,
      head,
      createdAt,
      checkout: await readCheckout(root, worktreePath, tempBranch),
      ...(await commitsOrUnknown(root, head, tempBranch, [`refs/heads/${targetBranch}`]))
    }
  })
}

const commitsOrUnknown = (...args: Parameters<typeof readCommits>): Promise<CleanupCommits> =>
  readCommits(...args).catch(() => ({ unmerged: null, onlyHere: 0 }))

async function readWorktree(
  root: string,
  worktree: GitWorktreeInfo,
  base: ProjectBase | null,
  known: KnownWorktrees
): Promise<CleanupWorktree> {
  const branch = branchOf(worktree) || null
  return {
    path: worktree.path,
    branch,
    head: worktree.head,
    tool: cleanupToolOfPath(worktree.path),
    checkout: await readCheckout(root, worktree.path, branch),
    locked: worktree.locked === true,
    listed: known.isListed(worktree.path),
    ...(await commitsOrUnknown(root, worktree.head, branch, base?.refs ?? null))
  }
}

async function newestSubjects(root: string, tip: string, refs: string[]): Promise<string[]> {
  const args = ['log', '--format=%s', `--max-count=${MAX_SUBJECTS}`, tip, '--not', ...refs]
  return (await gitOrNull(root, args))?.split(/\r?\n/).filter(Boolean) ?? []
}

async function readBranches(
  root: string,
  base: ProjectBase | null,
  worktrees: readonly GitWorktreeInfo[]
): Promise<Pick<CleanupProject, 'branches' | 'moreBranches'>> {
  const inUse = new Set(worktrees.map(branchOf))
  const text = await git(root, [
    'for-each-ref',
    '--sort=committerdate',
    '--format=%(refname:lstrip=2)%09%(objectname)%09%(committerdate:unix)%09%(contents:subject)',
    'refs/heads/'
  ])
  const loose = text.split(/\r?\n/).flatMap((line) => {
    const [name, head, at, ...subject] = line.split('\t')
    return name && head && !inUse.has(name)
      ? [{ name, head, committedAt: Number(at) * 1000 || 0, subject: subject.join('\t') }]
      : []
  })
  const isLongLived = (name: string): boolean =>
    isLongLivedBranchName(name) || name === base?.target
  const deletable = loose.filter(({ name }) => !isLongLived(name))
  const kept = loose.filter(({ name }) => isLongLived(name))
  const branches = await mapWithConcurrency(
    [...deletable.slice(0, MAX_LISTED_BRANCHES), ...kept],
    READS_AT_ONCE,
    async ({ subject, ...branch }): Promise<CleanupBranch> => {
      const refs = base?.refs ?? null
      const commits = await commitsOrUnknown(root, branch.head, branch.name, refs)
      return {
        ...branch,
        ...commits,
        longLived: isLongLived(branch.name),
        subjects: (commits.unmerged && refs && (await newestSubjects(root, branch.head, refs))) || [
          subject
        ]
      }
    }
  )
  return { branches, moreBranches: Math.max(0, deletable.length - MAX_LISTED_BRANCHES) }
}
