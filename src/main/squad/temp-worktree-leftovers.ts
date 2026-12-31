// What deleting a copy would lose. Anything that can't be read throws, and the caller keeps the copy.
import { lstat } from 'node:fs/promises'
import { join } from 'node:path'
import { isDefinitiveAbsence } from '../../shared/errors/definitive-filesystem-absence'
import { gitOptionalLocksDisabledEnv } from '../git/command-runner/git-environment/git-process-env'
import { resolveGitDir } from '../git/source-control/resolve-git-dir'
import { gitStreamStdout } from '../git/command-runner/git-stream-stdout'
import { readWorktreeAtRiskLocalFiles } from '../git/worktrees/removal/worktree-at-risk-local-files'
import { assertWorktreeCleanForRemoval } from '../git/worktrees/removal/worktree-removal-preflight'
import { isWorktreePathMissing } from '../workspaces/removal/worktree-removal-safety'
import { git, gitOrNull, type TempWorktreeHandle } from './temp-worktree-records'

export type WorktreeLeftovers = {
  /** Changed or new files not committed, those `git status` was told to skip included. */
  uncommitted: string[]
  /** Commits the target branch doesn't have. */
  unmerged: number
  /** Files git ignores that exist only here, such as an edited `.env`. */
  localFiles: string[]
  /** The checkout is not on its own branch: work may sit where the counts above don't look. */
  offBranch: boolean
}

const SCAN_TIMEOUT_MS = 60_000
/** More hidden files than this are not compared, so the copy is kept. */
const MAX_FLAGGED = 500
const HASH_BATCH = 50

export const hasLeftovers = (left: WorktreeLeftovers): boolean =>
  left.uncommitted.length > 0 || left.unmerged > 0 || left.localFiles.length > 0 || left.offBranch

export async function readWorktreeLeftovers(
  handle: Pick<TempWorktreeHandle, 'repoPath' | 'worktreePath' | 'tempBranch' | 'targetBranch'>
): Promise<WorktreeLeftovers> {
  const { repoPath, worktreePath, tempBranch, targetBranch } = handle
  const range = `refs/heads/${targetBranch}..refs/heads/${tempBranch}`
  const unmerged = Number(await git(repoPath, ['rev-list', '--count', range]))
  if (!Number.isInteger(unmerged)) {
    throw new Error(`Could not count the commits of ${tempBranch}.`)
  }
  return {
    unmerged,
    ...(await readCheckoutLeftovers({ repoPath, worktreePath, branch: tempBranch }))
  }
}

/** What a worktree's folder holds beside its commits; `branch` is the one it belongs on, if any. */
export async function readCheckoutLeftovers({
  repoPath,
  worktreePath,
  branch
}: {
  repoPath: string
  worktreePath: string
  branch: string | null
}): Promise<Omit<WorktreeLeftovers, 'unmerged'>> {
  if (await isWorktreePathMissing(worktreePath)) {
    return { uncommitted: [], localFiles: [], offBranch: false }
  }
  const head = await gitOrNull(worktreePath, ['symbolic-ref', '--quiet', '--short', 'HEAD'])
  const midway = await hasOperationUnderWay(worktreePath)
  const uncommitted = [
    ...(await readStatusPaths(worktreePath)),
    ...(await readHiddenChanges(worktreePath))
  ]
  if (uncommitted.length === 0) {
    // Also refuses submodule checkouts, whose own commits nothing here counts.
    await assertWorktreeCleanForRemoval(worktreePath)
  }
  const local = await readWorktreeAtRiskLocalFiles({ worktreePath, mainCheckoutPath: repoPath })
  if (!local.complete) {
    throw new Error(`Could not check every local file in ${worktreePath}.`)
  }
  return {
    uncommitted,
    localFiles: local.paths ?? local.samplePaths,
    offBranch: (branch !== null && head !== branch) || midway
  }
}

/** A merge, rebase or pick stopped halfway keeps work where no count here looks. */
async function hasOperationUnderWay(worktreePath: string): Promise<boolean> {
  const gitDir = await resolveGitDir(worktreePath)
  for (const name of ['MERGE_HEAD', 'CHERRY_PICK_HEAD', 'rebase-merge', 'rebase-apply']) {
    if (!(await isWorktreePathMissing(join(gitDir, name)))) {
      return true
    }
  }
  return false
}

/** Changed and new paths as `git status` sees them, whatever the user's settings hide from it. */
export async function readStatusPaths(worktreePath: string): Promise<string[]> {
  const records = await readRecords(worktreePath, [
    'status',
    '--porcelain',
    '-z',
    '--no-renames',
    '--untracked-files=all',
    '--ignore-submodules=none'
  ])
  return records.map((record) => record.slice(3))
}

/** Changes to files marked `skip-worktree` or `assume-unchanged`, which `git status` leaves out. */
async function readHiddenChanges(worktreePath: string): Promise<string[]> {
  const changed: string[] = []
  const compare: { path: string; oid: string }[] = []
  for (const record of await readRecords(worktreePath, ['ls-files', '-v', '-s', '-z'])) {
    const [, tag, mode, oid, path] = /^(\S) (\d+) ([0-9a-f]+) \d+\t([^]*)$/.exec(record) ?? []
    if (!tag || !mode || !oid || !path) {
      throw new Error(`Could not read the file list of ${worktreePath}.`)
    }
    if (tag !== 'S' && tag !== tag.toLowerCase()) {
      continue
    }
    const info = await lstat(join(worktreePath, path)).catch((error: unknown) => {
      if (isDefinitiveAbsence(error)) {
        return null
      }
      throw error
    })
    if (!info) {
      // A sparse checkout leaves its skipped files out; otherwise the file was deleted.
      if (tag.toUpperCase() !== 'S') {
        changed.push(path)
      }
    } else if (
      !info.isFile() ||
      (process.platform !== 'win32' && (mode === '100755') !== Boolean(info.mode & 0o100))
    ) {
      changed.push(path)
    } else {
      compare.push({ path, oid })
    }
    if (compare.length > MAX_FLAGGED) {
      throw new Error(`Too many files are hidden from git status in ${worktreePath}.`)
    }
  }
  for (let at = 0; at < compare.length; at += HASH_BATCH) {
    const batch = compare.slice(at, at + HASH_BATCH)
    const paths = batch.map(({ path }) => path)
    const hashes = (await git(worktreePath, ['hash-object', '--', ...paths])).split(/\r?\n/)
    changed.push(...batch.flatMap(({ path, oid }, index) => (hashes[index] === oid ? [] : [path])))
  }
  return changed
}

/** NUL-ended records, streamed: a large project's file list is longer than one buffer takes. */
async function readRecords(cwd: string, args: string[]): Promise<string[]> {
  const records: string[] = []
  let carry = ''
  await gitStreamStdout(args, {
    cwd,
    env: gitOptionalLocksDisabledEnv(),
    timeoutMs: SCAN_TIMEOUT_MS,
    maxBuffer: Number.MAX_SAFE_INTEGER,
    onStdout: (chunk) => {
      const parts = (carry + chunk).split('\0')
      carry = parts.pop() ?? ''
      for (const part of parts) {
        records.push(part)
      }
      return undefined
    }
  })
  return carry ? [...records, carry] : records
}
