import { execFileSync } from 'node:child_process'
import {
  cpSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it, onTestFinished } from 'vitest'
import type { CleanupSeen } from '../../shared/squad/cleanup-overview'
import { readProjectLeftovers } from './project-leftovers'
import { ProjectLeftoverRemoval } from './project-leftover-removal'
import { TempWorktreeManager } from './temp-worktree-manager'
import { RepoWriteLockQueue } from './write-lock-queue'

// What these deletes may never lose without their owner having seen it. Real git.

function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()
}

function commit(path: string, file: string, text: string): string {
  writeFileSync(join(path, file), text)
  git(path, 'add', '.')
  git(path, 'commit', '-qm', `change ${file}`)
  return git(path, 'rev-parse', 'HEAD')
}

const folder = () => realpathSync.native(mkdtempSync(join(tmpdir(), 'squad-leftover-')))
let template: string | undefined
afterAll(() => template && rmSync(template, { recursive: true, force: true, maxRetries: 5 }))

/** A project on `main`, beside a folder for other tools' worktrees. */
function project() {
  if (!template) {
    template = folder()
    git(template, 'init', '-q', '-b', 'main')
    git(template, 'config', 'user.name', 'Test')
    git(template, 'config', 'user.email', 'test@example.com')
    git(template, 'config', 'core.autocrlf', 'false')
    commit(template, 'shared.txt', 'one\n')
  }
  const root = folder()
  onTestFinished(() => rmSync(root, { recursive: true, force: true, maxRetries: 5 }))
  const path = join(root, 'project')
  cpSync(template, path, { recursive: true })
  const worktree = (name: string, ...how: string[]) => {
    const at = join(root, name)
    git(path, 'worktree', 'add', '-q', ...how, at)
    return at
  }
  const read = () =>
    readProjectLeftovers(
      'repo',
      path,
      { isManaged: () => false, isListed: () => false },
      new Set(['live-group'])
    )
  const tool = async (): Promise<{ path: string; seen: CleanupSeen }> => {
    const [found] = (await read()).worktrees
    if (!found) {
      throw new Error('no worktree')
    }
    return { path: found.path, seen: { head: found.head, checkout: found.checkout } }
  }
  return { path, worktree, read, tool }
}

const removal = () => new ProjectLeftoverRemoval(new RepoWriteLockQueue())
const branchesOf = (path: string) => git(path, 'branch', '--format=%(refname:short)').split(/\r?\n/)

describe('a branch no worktree is on', () => {
  it('goes at once when merged, squashed merges included, and else only once agreed to', async () => {
    const { path, read } = project()
    git(path, 'checkout', '-q', '-b', 'squashed')
    commit(path, 'a.txt', 'a')
    commit(path, 'b.txt', 'b')
    git(path, 'checkout', '-q', '-b', 'open', 'main')
    const open = commit(path, 'c.txt', 'c')
    git(path, 'checkout', '-q', 'main')
    git(path, 'merge', '-q', '--squash', 'squashed')
    git(path, 'commit', '-qm', 'squash')

    const { branches } = await read()
    const facts = Object.fromEntries(branches.map((branch) => [branch.name, branch]))
    expect(facts.squashed).toMatchObject({ unmerged: 0, longLived: false })
    expect(facts.open).toMatchObject({ unmerged: 1, onlyHere: 1, head: open })

    const merged = { name: 'squashed', head: facts.squashed!.head, discard: false }
    expect(await removal().branch(path, merged)).toEqual({ removed: true })
    expect(await removal().branch(path, { name: 'open', head: open, discard: false })).toEqual({
      removed: false,
      reason: 'unsaved'
    })
    expect(branchesOf(path)).toContain('open')
    expect(await removal().branch(path, { name: 'open', head: open, discard: true })).toEqual({
      removed: true
    })
    expect(branchesOf(path)).toEqual(['main'])
  })

  it('counts commits another branch or the remote still has as not lost', async () => {
    const { path, read } = project()
    git(path, 'checkout', '-q', '-b', 'pushed')
    const head = commit(path, 'a.txt', 'a')
    git(path, 'update-ref', 'refs/remotes/origin/pushed', head)
    git(path, 'checkout', '-q', 'main')
    expect((await read()).branches[0]).toMatchObject({ unmerged: 1, onlyHere: 0 })
  })

  it.each([
    ['test', 'long-lived'],
    ['release/2', 'long-lived'],
    ['main', 'long-lived'],
    ['elsewhere', 'in-use']
  ])('never goes when it is %s, even agreed to', async (name, reason) => {
    const { path, worktree } = project()
    if (name === 'elsewhere') {
      worktree('other', '-b', name)
    } else if (name === 'main') {
      git(path, 'checkout', '-q', '-b', 'work')
    } else {
      git(path, 'branch', name)
    }
    const head = git(path, 'rev-parse', name)
    expect(await removal().branch(path, { name, head, discard: true })).toEqual({
      removed: false,
      reason
    })
    expect(branchesOf(path)).toContain(name)
  })

  it('stays when somebody committed to it since it was shown', async () => {
    const { path } = project()
    const head = git(path, 'rev-parse', 'main')
    git(path, 'checkout', '-q', '-b', 'moving')
    commit(path, 'a.txt', 'a')
    git(path, 'checkout', '-q', 'main')
    expect(await removal().branch(path, { name: 'moving', head, discard: true })).toMatchObject({
      removed: false,
      reason: 'changed'
    })
  })
})

describe('a worktree another tool made', () => {
  it('goes with its merged branch, and leaves one with commits of its own', async () => {
    const { path, worktree, tool } = project()
    const merged = worktree('merged', '-b', 'merged')
    expect(await removal().worktree(path, { ...(await tool()), discard: false })).toEqual({
      removed: true
    })
    expect(existsSync(merged)).toBe(false)
    expect(branchesOf(path)).toEqual(['main'])

    const open = worktree('open', '-b', 'open')
    const head = commit(open, 'work.txt', 'done')
    expect(await removal().worktree(path, { ...(await tool()), discard: false })).toEqual({
      removed: true,
      keptBranch: 'open'
    })
    expect(existsSync(open)).toBe(false)
    expect(git(path, 'rev-parse', 'open')).toBe(head)
  })

  it.each([
    ['a changed file', (at: string) => writeFileSync(join(at, 'shared.txt'), 'changed\n')],
    [
      'a change git status skips',
      (at: string) => {
        git(at, 'update-index', '--skip-worktree', 'shared.txt')
        writeFileSync(join(at, 'shared.txt'), 'hidden\n')
      }
    ],
    [
      'an ignored file that is only there',
      (at: string) => {
        writeFileSync(join(at, '.gitignore'), '.env\n')
        git(at, 'add', '.')
        git(at, 'commit', '-qm', 'ignore')
        writeFileSync(join(at, '.env'), 'KEY=1')
      }
    ]
  ])('stays with %s until its owner agreed to lose that much', async (_what, change) => {
    const { path, worktree, tool } = project()
    const at = worktree('work', '-b', 'work')
    change(at)
    const shown = await tool()
    expect(await removal().worktree(path, { ...shown, discard: false })).toMatchObject({
      removed: false,
      reason: 'unsaved'
    })
    writeFileSync(join(at, 'later.txt'), 'made after it was shown')
    expect(await removal().worktree(path, { ...shown, discard: true })).toMatchObject({
      removed: false,
      reason: 'changed'
    })
    expect(readFileSync(join(at, 'later.txt'), 'utf8')).toBe('made after it was shown')
    expect(await removal().worktree(path, { ...(await tool()), discard: true })).toMatchObject({
      removed: true
    })
    expect(existsSync(at)).toBe(false)
  })

  it('keeps commits made on no branch', async () => {
    const { path, worktree, tool } = project()
    const at = worktree('loose', '--detach')
    const head = commit(at, 'work.txt', 'done')
    await removal().worktree(path, { ...(await tool()), discard: false })
    expect(git(path, 'branch', '--contains', head)).not.toBe('')
  })

  it('keeps commits made on no branch whose folder is already gone', async () => {
    const { path, worktree, tool } = project()
    const at = worktree('loose', '--detach')
    const head = commit(at, 'work.txt', 'done')
    rmSync(at, { recursive: true, force: true, maxRetries: 5 })
    expect(await removal().worktree(path, { ...(await tool()), discard: false })).toEqual({
      removed: false,
      reason: 'unsaved'
    })
    expect(git(path, 'worktree', 'list')).toContain(head.slice(0, 7))
  })

  it('stays while it is locked, and is never the project’s own folder', async () => {
    const { path, worktree, tool } = project()
    worktree('locked', '-b', 'locked')
    git(path, 'worktree', 'lock', join(path, '..', 'locked'))
    expect(await removal().worktree(path, { ...(await tool()), discard: true })).toMatchObject({
      reason: 'locked'
    })
    const seen: CleanupSeen = {
      head: git(path, 'rev-parse', 'HEAD'),
      checkout: { state: 'read', uncommitted: 0, localFiles: 0 }
    }
    expect(await removal().worktree(path, { path, seen, discard: true })).toMatchObject({
      reason: 'in-use'
    })
  })
})

describe('a copy Squad made', () => {
  it('is listed only without its group, and goes whole once its owner saw what it holds', async () => {
    const { path, read } = project()
    const copies = new TempWorktreeManager(new RepoWriteLockQueue())
    const make = (groupId: string) =>
      copies.create({ repoPath: path, botId: 'group', taskId: groupId, groupId })
    await make('live-group')
    const handle = await make('gone-group')
    commit(handle.worktreePath, 'work.txt', 'done')
    writeFileSync(join(handle.worktreePath, 'more.txt'), 'unsaved')

    const { copies: listed, worktrees } = await read()
    expect(worktrees).toEqual([])
    expect(listed).toHaveLength(1)
    const [shown] = listed
    expect(shown).toMatchObject({
      branch: handle.tempBranch,
      unmerged: 1,
      onlyHere: 1,
      checkout: { state: 'read', uncommitted: 1, localFiles: 0 }
    })
    const seen = { head: shown!.head, checkout: shown!.checkout }
    writeFileSync(join(handle.worktreePath, 'later.txt'), 'later')
    expect(await removal().copy(handle, seen)).toMatchObject({ reason: 'changed' })
    expect(existsSync(join(handle.worktreePath, 'more.txt'))).toBe(true)

    const again = (await read()).copies[0]!
    expect(await removal().copy(handle, { head: again.head, checkout: again.checkout })).toEqual({
      removed: true
    })
    expect(existsSync(handle.worktreePath)).toBe(false)
    expect(branchesOf(path)).not.toContain(handle.tempBranch)
  })
})
