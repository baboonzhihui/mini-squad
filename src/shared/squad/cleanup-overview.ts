// What the archive and cleanup page shows of a host: each group's code, and what each project still
// holds that Squad didn't make or that lost its group.
import type { BotGroupCodeLeft } from '../bots/bot-group-code'

/** `unknown`: something in it couldn't be read, so nothing about it is certain. */
export type CleanupCheckout =
  | { state: 'read'; uncommitted: number; localFiles: number }
  | { state: 'unknown' }

/** What its owner was shown before agreeing to lose it. The host refuses when there is more now. */
export type CleanupSeen = { head: string; checkout: CleanupCheckout }

export type CleanupGroup = {
  groupId: string
  code: BotGroupCodeLeft
  /** The commit of its branch; null without a copy, or when it couldn't be read. */
  head: string | null
  openTodos: number
  /** A question of its bots still waits for the owner. */
  waitsForOwner: boolean
}

/** Commits of a branch that its project's default branch lacks. */
export type CleanupCommits = {
  /** 0 also for work that landed squashed or rebased; null when it couldn't be told. */
  unmerged: number | null
  /** Of those, the ones on no other branch, here or as last seen on a remote. */
  onlyHere: number
}

export type CleanupCopy = CleanupCommits & {
  path: string
  branch: string
  target: string
  head: string
  createdAt: number
  checkout: CleanupCheckout
}

export const CLEANUP_TOOLS = ['claude', 'codex', 'cursor', 'gsd', 'other'] as const
export type CleanupTool = (typeof CLEANUP_TOOLS)[number]

export type CleanupWorktree = CleanupCommits & {
  path: string
  /** Null on no branch. */
  branch: string | null
  head: string
  tool: CleanupTool
  checkout: CleanupCheckout
  /** Git keeps a locked worktree until its lock is taken off. */
  locked: boolean
  /** The sidebar lists it as a workspace, where it is managed. */
  listed: boolean
}

export type CleanupBranch = CleanupCommits & {
  name: string
  head: string
  committedAt: number
  /** The first lines of its newest commits not merged, or of its last commit when all are. */
  subjects: string[]
  /** `main`, `test` and the like: shown, never deleted here. */
  longLived: boolean
}

export type CleanupProject = {
  repoId: string
  /** The branch merges are judged against; null when the project has none. */
  target: string | null
  copies: CleanupCopy[]
  worktrees: CleanupWorktree[]
  branches: CleanupBranch[]
  /** Branches past the most this lists. */
  moreBranches: number
}

/** `changed`: there is more to lose than its owner was shown. */
export type CleanupRemovalRefusal =
  | 'gone'
  | 'changed'
  | 'unsaved'
  | 'in-use'
  | 'long-lived'
  | 'locked'
  | 'failed'

/** `changed`: there are commits its owner was not shown. */
export type CleanupMergeOutcome =
  | { kind: 'merged' }
  | {
      kind: 'refused'
      reason: 'uncommitted' | 'empty' | 'conflict' | 'blocked' | 'branch' | 'changed'
      message: string
    }

export type CleanupRemoval =
  | {
      removed: true
      /** The branch its commits stay on; absent when nothing of it is left. */
      keptBranch?: string
    }
  | { removed: false; reason: CleanupRemovalRefusal; detail?: string }

const LONG_LIVED =
  /^(?:main|master|trunk|dev|develop|development|test|testing|qa|uat|sit|stage|staging|pre|preprod|prod|production|release|gh-pages)$|^(?:release|releases|hotfix|support|env)\//i

/** Branches a team keeps, by name. */
export const isLongLivedBranchName = (name: string): boolean => LONG_LIVED.test(name)

const TOOL_FOLDERS: readonly [string, CleanupTool][] = [
  ['/.claude/worktrees/', 'claude'],
  ['/.codex/worktrees/', 'codex'],
  ['/.cursor/worktrees/', 'cursor'],
  ['/.gsd-workspaces/', 'gsd']
]

/** Which tool made a worktree, by the folder each keeps them in. */
export function cleanupToolOfPath(path: string): CleanupTool {
  const normalized = `${path.replaceAll('\\', '/')}/`
  // The innermost folder names it: a project may itself be another tool's worktree.
  const found = TOOL_FOLDERS.map(([folder, tool]) => ({
    tool,
    at: normalized.lastIndexOf(folder)
  })).reduce((inner, next) => (next.at > inner.at ? next : inner))
  return found.at < 0 ? 'other' : found.tool
}

/** Whether more would be lost now than was shown: another commit, or more files. */
export function losesMoreThanSeen(seen: CleanupSeen, now: CleanupSeen): boolean {
  if (seen.head !== now.head) {
    return true
  }
  // Told that nothing about it is certain, its owner agreed to whatever it holds.
  if (seen.checkout.state === 'unknown') {
    return false
  }
  return (
    now.checkout.state === 'unknown' ||
    now.checkout.uncommitted > seen.checkout.uncommitted ||
    now.checkout.localFiles > seen.checkout.localFiles
  )
}
