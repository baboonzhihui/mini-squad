// What Git's own config keeps about each separate copy, so a copy is known again after a restart.
import { resolve } from 'node:path'
import type { GitWorktreeInfo } from '../../shared/worktree/types'
import { gitExecFileAsync } from '../git/command-runner/git-exec-file'
import { areWorktreePathsEqual } from '../git/worktrees/catalog/worktree-path-comparison'
import { listWorktreesStrict } from '../git/worktrees/catalog/worktree-listing'
import { resolveWorktreeAddTimeoutMs } from '../git/worktrees/worktree-operation-options'

export type TempWorktreeHandle = {
  repoPath: string
  worktreePath: string
  tempBranch: string
  targetBranch: string
  botId: string
  taskId: string
  createdAt: number
  /** The group whose members all work in it; it outlives its merges. */
  groupId?: string
}

export const TEMP_BRANCH_PREFIX = 'squad/tmp/'
export const ROOM_BRANCH_PREFIX = 'squad/room/'

type FactKey = 'target' | 'bot' | 'task' | 'created' | 'group' | 'path' | 'merging'
type Facts = Partial<Record<FactKey, string>>

const FACT_KEYS: readonly FactKey[] = [
  'target',
  'bot',
  'task',
  'created',
  'group',
  'path',
  'merging'
]

/** Checkouts and merges write as many files as a new worktree does. */
export async function git(
  cwd: string,
  args: string[],
  timeout = resolveWorktreeAddTimeoutMs()
): Promise<string> {
  const { stdout } = await gitExecFileAsync(args, { cwd, timeout })
  return stdout.trim()
}

/** Null when git says no, as it does for a key or ref that is not there. */
export const gitOrNull = (cwd: string, args: string[]): Promise<string | null> =>
  git(cwd, args).catch(() => null)

export const branchOf = (worktree: Pick<GitWorktreeInfo, 'branch'>): string =>
  worktree.branch.replace(/^refs\/heads\//, '')

export async function writeFacts(repoPath: string, branch: string, facts: Facts): Promise<void> {
  for (const [key, value] of Object.entries(facts)) {
    await git(repoPath, ['config', '--local', `branch.${branch}.squad-${key}`, value])
  }
}

export async function dropFact(repoPath: string, branch: string, key: FactKey): Promise<void> {
  await gitOrNull(repoPath, ['config', '--local', '--unset-all', `branch.${branch}.squad-${key}`])
}

/** Every copy's facts by branch, in one read. */
export async function readFacts(repoPath: string): Promise<Map<string, Facts>> {
  const text = await gitOrNull(repoPath, [
    'config',
    '--local',
    '-z',
    '--get-regexp',
    '^branch\\.squad/(tmp|room)/.*\\.squad-'
  ])
  const found = new Map<string, Facts>()
  for (const entry of (text ?? '').split('\0')) {
    const [name = '', ...value] = entry.split('\n')
    const [, branch, key] = /^branch\.(.+)\.squad-([a-z]+)$/.exec(name) ?? []
    const known = FACT_KEYS.find((candidate) => candidate === key)
    if (branch && known) {
      found.set(branch, { ...found.get(branch), [known]: value.join('\n') })
    }
  }
  return found
}

/** The copies of this project, whichever run of Squad made them. Known by path first: one stopped
 *  halfway through a merge, or switched away by a bot, is not on its own branch. */
export async function readHandles(repoPath: string): Promise<TempWorktreeHandle[]> {
  const worktrees = await listWorktreesStrict(resolve(repoPath))
  const facts = await readFacts(resolve(repoPath))
  const root = worktrees[0] ? resolve(worktrees[0].path) : resolve(repoPath)
  return worktrees.flatMap((worktree) => {
    const branch =
      [...facts].find(([, { path }]) => path && areWorktreePathsEqual(path, worktree.path))?.[0] ??
      branchOf(worktree)
    const own = branch ? facts.get(branch) : undefined
    return branch && own?.target
      ? [
          {
            repoPath: root,
            worktreePath: resolve(worktree.path),
            tempBranch: branch,
            targetBranch: own.target,
            botId: own.bot ?? '',
            taskId: own.task ?? '',
            createdAt: Number(own.created) || 0,
            ...(own.group ? { groupId: own.group } : {})
          }
        ]
      : []
  })
}
