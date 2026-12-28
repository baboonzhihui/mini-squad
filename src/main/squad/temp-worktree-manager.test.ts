import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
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

function repo(): string {
  const path = realpathSync.native(mkdtempSync(join(tmpdir(), 'squad-copy-')))
  folders.push(path)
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
