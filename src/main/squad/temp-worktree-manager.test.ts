import { execFileSync } from 'node:child_process'
import {
  cpSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  unlinkSync,
  writeFileSync
} from 'node:fs'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, describe, expect, it } from 'vitest'
import { TempWorktreeManager } from './temp-worktree-manager'
import { RepoWriteLockQueue } from './write-lock-queue'

// What no bot may lose or move: work not committed yet, the owner's branch and files, and copies
// made before a restart.

const folders: string[] = []
afterEach(async () => {
  await Promise.all(
    folders.splice(0).map((folder) => rm(folder, { recursive: true, force: true, maxRetries: 5 }))
  )
})

function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()
}

let template: string | undefined

/** Each test's own project: a copy of one made once, since every git command costs a process. */
function repo(): string {
  template ??= newRepo()
  const path = emptyFolder()
  folders.push(path)
  cpSync(template, path, { recursive: true })
  return path
}

afterAll(async () => {
  if (template) {
    await rm(template, { recursive: true, force: true, maxRetries: 5 })
  }
})

const emptyFolder = () => realpathSync.native(mkdtempSync(join(tmpdir(), 'squad-copy-')))

function newRepo(): string {
  const path = emptyFolder()
  git(path, 'init', '-q')
  git(path, 'checkout', '-q', '-b', 'main')
  git(path, 'config', 'user.name', 'Test')
  git(path, 'config', 'user.email', 'test@example.com')
  git(path, 'config', 'core.autocrlf', 'false')
  commit(path, 'shared.txt', 'one\n')
  return path
}

function commit(path: string, file: string, text: string): void {
  writeFileSync(join(path, file), text)
  git(path, 'add', '.')
  git(path, 'commit', '-qm', `change ${file}`)
}

/** Each a fresh process as far as the copies are concerned: nothing is kept in memory. */
const squad = () => new TempWorktreeManager(new RepoWriteLockQueue())
const copyOf = (repoPath: string, taskId = 'task') =>
  squad().create({ repoPath, botId: '前端', taskId })
const merge = async (worktreePath: string) =>
  squad().mergeBackAndCleanup(await squad().find(worktreePath))

describe('a bot’s separate copy', () => {
  it('refuses to merge work that is not committed, and keeps it', async () => {
    const path = repo()
    const { worktreePath } = await copyOf(path)
    writeFileSync(join(worktreePath, 'work.txt'), 'unsaved')

    expect(await merge(worktreePath)).toMatchObject({ merged: false, reason: 'uncommitted' })
    expect(readFileSync(join(worktreePath, 'work.txt'), 'utf8')).toBe('unsaved')

    git(worktreePath, 'add', '.')
    git(worktreePath, 'commit', '-qm', 'work')
    expect(await merge(worktreePath)).toEqual({ merged: true, targetBranch: 'main', cleaned: true })
    expect(readFileSync(join(path, 'work.txt'), 'utf8')).toBe('unsaved')
    expect(existsSync(worktreePath)).toBe(false)
    expect(git(path, 'branch', '--list', 'squad/*')).toBe('')
    expect(git(path, 'status', '--porcelain')).toBe('')
  })

  it('keeps a copy with nothing committed', async () => {
    const path = repo()
    const { worktreePath } = await copyOf(path)
    expect(await merge(worktreePath)).toMatchObject({ merged: false, reason: 'empty' })
    expect(existsSync(worktreePath)).toBe(true)
  })

  it('merges into its target without touching the branch the owner is on', async () => {
    const path = repo()
    const { worktreePath } = await copyOf(path)
    commit(worktreePath, 'work.txt', 'done')
    git(path, 'checkout', '-q', '-b', 'mine')
    writeFileSync(join(path, 'shared.txt'), 'mine, unsaved\n')

    expect(await merge(worktreePath)).toMatchObject({ merged: true, cleaned: true })
    expect(git(path, 'symbolic-ref', '--short', 'HEAD')).toBe('mine')
    expect(readFileSync(join(path, 'shared.txt'), 'utf8')).toBe('mine, unsaved\n')
    expect(existsSync(join(path, 'work.txt'))).toBe(false)
    expect(git(path, 'show', 'main:work.txt')).toBe('done')
  })

  it('leaves both sides as they were on a conflict, and merges once it is resolved', async () => {
    const path = repo()
    const first = await copyOf(path, 'first')
    const second = await copyOf(path, 'second')
    commit(first.worktreePath, 'shared.txt', 'first\n')
    commit(second.worktreePath, 'shared.txt', 'second\n')
    expect(await merge(first.worktreePath)).toMatchObject({ merged: true })
    const target = git(path, 'rev-parse', 'main')

    expect(await merge(second.worktreePath)).toMatchObject({ merged: false, reason: 'conflict' })
    expect(git(path, 'rev-parse', 'main')).toBe(target)
    expect(git(path, 'status', '--porcelain')).toBe('')
    expect(git(second.worktreePath, 'symbolic-ref', '--short', 'HEAD')).toBe(second.tempBranch)
    expect(git(second.worktreePath, 'status', '--porcelain')).toBe('')

    expect(() => git(second.worktreePath, 'merge', 'main')).toThrow()
    commit(second.worktreePath, 'shared.txt', 'both\n')
    expect(await merge(second.worktreePath)).toMatchObject({ merged: true })
    expect(readFileSync(join(path, 'shared.txt'), 'utf8')).toBe('both\n')
  })

  it('does not merge over the owner’s unsaved changes', async () => {
    const path = repo()
    const { worktreePath } = await copyOf(path)
    commit(worktreePath, 'shared.txt', 'from the bot\n')
    writeFileSync(join(path, 'shared.txt'), 'mine, unsaved\n')

    expect(await merge(worktreePath)).toMatchObject({ merged: false, reason: 'blocked' })
    expect(readFileSync(join(path, 'shared.txt'), 'utf8')).toBe('mine, unsaved\n')
    expect(readFileSync(join(worktreePath, 'shared.txt'), 'utf8')).toBe('from the bot\n')
  })

  it('lists and drops copies made before a restart, and only its own', async () => {
    const path = repo()
    const made = await copyOf(path)
    git(path, 'worktree', 'add', '-q', '-b', 'other', join(path, '.squad', 'worktrees', 'other'))
    expect(await squad().list(path)).toEqual([made])
    await expect(squad().find(join(path, '.squad', 'worktrees', 'other'))).rejects.toThrow()
    await expect(squad().find(path)).rejects.toThrow()

    // Its folder may be gone already.
    await rm(made.worktreePath, { recursive: true, force: true })
    await squad().cleanup(await squad().find(made.worktreePath))
    expect(await squad().list(path)).toEqual([])
    expect(git(path, 'branch', '--list', 'squad/*')).toBe('')
  })
})

describe('a group’s copy', () => {
  const roomOf = (repoPath: string, groupId: string) =>
    squad().create({ repoPath, botId: 'group', taskId: groupId, groupId })
  const again = async (repoPath: string, groupId: string) => {
    const handle = await squad().findOfGroup(repoPath, groupId)
    if (!handle) {
      throw new Error(`no copy of ${groupId}`)
    }
    return handle
  }

  it('goes on after a merge, and the second group resolves its conflict in its own copy', async () => {
    const path = repo()
    const first = await roomOf(path, 'aaaaaaaa-1')
    const second = await roomOf(path, 'bbbbbbbb-2')
    commit(first.worktreePath, 'shared.txt', 'first\n')
    commit(second.worktreePath, 'shared.txt', 'second\n')
    expect(readFileSync(join(path, 'shared.txt'), 'utf8')).toBe('one\n')

    // Both finish at once: they take turns.
    const manager = squad()
    const [one, two] = await Promise.all([manager.mergeBack(first), manager.mergeBack(second)])
    expect(one).toEqual({ merged: true, targetBranch: 'main' })
    expect(two).toMatchObject({ merged: false, reason: 'conflict' })
    expect(readFileSync(join(path, 'shared.txt'), 'utf8')).toBe('first\n')
    expect(readFileSync(join(second.worktreePath, 'shared.txt'), 'utf8')).toBe('second\n')
    expect(git(first.worktreePath, 'rev-parse', 'HEAD')).toBe(git(path, 'rev-parse', 'main'))
    expect(git(first.worktreePath, 'symbolic-ref', '--short', 'HEAD')).toBe(first.tempBranch)

    expect(() => git(second.worktreePath, 'merge', 'main')).toThrow()
    commit(second.worktreePath, 'shared.txt', 'both\n')
    expect(await squad().mergeBack(second)).toMatchObject({ merged: true })
    expect(readFileSync(join(path, 'shared.txt'), 'utf8')).toBe('both\n')
    expect(existsSync(second.worktreePath)).toBe(true)
  })

  it('picks up a merge a restart cut short, losing neither side', async () => {
    const path = repo()
    const { worktreePath, tempBranch } = await roomOf(path, 'aaaaaaaa-1')
    commit(worktreePath, 'shared.txt', 'group\n')
    commit(path, 'shared.txt', 'owner\n')
    const target = git(path, 'rev-parse', 'main')
    git(path, 'config', `branch.${tempBranch}.squad-merging`, target)
    git(worktreePath, 'checkout', '-q', '--detach', target)
    expect(() => git(worktreePath, 'merge', '--no-ff', tempBranch)).toThrow()

    const handle = await again(path, 'aaaaaaaa-1')
    expect(handle.tempBranch).toBe(tempBranch)
    expect(await squad().mergeBack(handle)).toMatchObject({ merged: false, reason: 'conflict' })
    expect(git(worktreePath, 'symbolic-ref', '--short', 'HEAD')).toBe(tempBranch)
    expect(readFileSync(join(worktreePath, 'shared.txt'), 'utf8')).toBe('group\n')
    expect(git(path, 'rev-parse', 'main')).toBe(target)
  })

  it('does not merge over changes git status is told to skip', async () => {
    const path = repo()
    const handle = await roomOf(path, 'aaaaaaaa-1')
    commit(handle.worktreePath, 'shared.txt', 'group\n')
    git(path, 'update-index', '--assume-unchanged', 'shared.txt')
    writeFileSync(join(path, 'shared.txt'), 'mine, hidden\n')
    expect(await squad().mergeBack(handle)).toMatchObject({ merged: false, reason: 'blocked' })
    expect(readFileSync(join(path, 'shared.txt'), 'utf8')).toBe('mine, hidden\n')
  })

  it('is deleted with its branch once everything in it is merged', async () => {
    const path = repo()
    const handle = await roomOf(path, 'aaaaaaaa-1')
    commit(handle.worktreePath, 'work.txt', 'done')
    await squad().mergeBack(handle)
    git(handle.worktreePath, 'update-index', '--skip-worktree', 'shared.txt')
    expect(await squad().removeIfSaved(await again(path, 'aaaaaaaa-1'))).toEqual({ removed: true })
    expect(existsSync(handle.worktreePath)).toBe(false)
    expect(git(path, 'branch', '--list', 'squad/*')).toBe('')
    expect(readFileSync(join(path, 'work.txt'), 'utf8')).toBe('done')
  })

  it('is out of reach of the commands for a bot’s own copy', async () => {
    const path = repo()
    const { worktreePath } = await roomOf(path, 'aaaaaaaa-1')
    commit(worktreePath, 'work.txt', 'done')
    const found = await squad().find(worktreePath)
    await expect(squad().mergeBackAndCleanup(found)).rejects.toThrow()
    await expect(squad().cleanup(found)).rejects.toThrow()
    expect(existsSync(join(worktreePath, 'work.txt'))).toBe(true)
    expect(existsSync(join(path, 'work.txt'))).toBe(false)
  })

  const hide = (copy: string, how: string) => {
    git(copy, 'update-index', how, 'shared.txt')
    writeFileSync(join(copy, 'shared.txt'), 'hidden\n')
  }
  const kept: [string, (copy: string, path: string) => void][] = [
    ['a changed file', (copy) => writeFileSync(join(copy, 'shared.txt'), 'changed\n')],
    ['a new file', (copy) => writeFileSync(join(copy, 'new.txt'), 'new')],
    ['an unmerged commit', (copy) => commit(copy, 'work.txt', 'done')],
    ['a change marked skip-worktree', (copy) => hide(copy, '--skip-worktree')],
    ['a change marked assume-unchanged', (copy) => hide(copy, '--assume-unchanged')],
    [
      'a deletion marked assume-unchanged',
      (copy) => {
        git(copy, 'update-index', '--assume-unchanged', 'shared.txt')
        unlinkSync(join(copy, 'shared.txt'))
      }
    ],
    [
      'an ignored file that is only there',
      (copy, path) => {
        writeFileSync(join(path, '.git', 'info', 'exclude'), '.env\n')
        writeFileSync(join(copy, '.env'), 'KEY=1')
      }
    ],
    [
      'commits on another branch',
      (copy) => {
        git(copy, 'checkout', '-q', '-b', 'side')
        commit(copy, 'work.txt', 'done')
      }
    ],
    ['a target branch that is gone', (_copy, path) => git(path, 'branch', '-m', 'main', 'renamed')],
    [
      'an index that can’t be read',
      (copy) => writeFileSync(git(copy, 'rev-parse', '--git-path', 'index'), 'x')
    ]
  ]
  it.each(kept)('is kept with %s', async (_what, change) => {
    const path = repo()
    const handle = await roomOf(path, 'aaaaaaaa-1')
    change(handle.worktreePath, path)
    const tip = git(path, 'rev-parse', handle.tempBranch)
    expect(await squad().removeIfSaved(await again(path, 'aaaaaaaa-1'))).toMatchObject({
      removed: false
    })
    expect(existsSync(join(handle.worktreePath, '.git'))).toBe(true)
    expect(git(path, 'rev-parse', handle.tempBranch)).toBe(tip)
  })
})
