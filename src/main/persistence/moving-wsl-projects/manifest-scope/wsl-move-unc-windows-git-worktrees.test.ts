// A repo added by its share path (`\\wsl.localhost\…`, the usual way) whose worktrees Git for
// Windows made has `//wsl.localhost/…` links the host's Git can't follow. The move must refuse it
// until Repair, and must not read the share while the distro is stopped.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, realpathSync, rmSync, unlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, posix } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { toWindowsWslUncPath, wslUncPathToLinux } from '../../../../shared/file-access/wsl-paths'
import type { Repo } from '../../../../shared/repository/repo-types'
import { readWslMoveSourceDrives } from '../execution/wsl-move-driver-source-drives'
import { collectWslMoveScope } from './wsl-move-scope'
import { windowsGitWorktreeVerdict } from './wsl-move-windows-git-worktrees'
import { repairWslMoveWindowsGitWorktrees } from './wsl-move-worktree-repair'

const DISTRO = 'Ubuntu'

const git = (cwd: string, ...args: string[]): string =>
  execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })

describe('a share-path repo with Git-for-Windows worktrees', () => {
  let root: string
  let repo: Repo
  let windowsHost = false
  let linuxRoot = ''
  const fixtureReadable = (linuxPath: string): string => {
    if (!windowsHost) {
      return linuxPath
    }
    if (linuxPath === linuxRoot) {
      return root
    }
    if (linuxPath.startsWith(`${linuxRoot}/`)) {
      return join(root, ...linuxPath.slice(linuxRoot.length + 1).split('/'))
    }
    return linuxPath
  }
  const fixtureLinux = (...parts: string[]): string => posix.join(linuxRoot, ...parts)
  const writeMarkerFile = (file: string, text: string): void => {
    if (process.platform === 'win32') {
      unlinkSync(file)
    }
    writeFileSync(file, text)
  }
  const rewriteRepairLinks = (cwd: string, args: readonly string[]): void => {
    if (!windowsHost || args[0] !== 'worktree' || args[1] !== 'repair') {
      return
    }
    for (const linuxWorktree of args.slice(args.indexOf('--') + 1)) {
      const id = posix.basename(linuxWorktree)
      writeMarkerFile(
        join(fixtureReadable(linuxWorktree), '.git'),
        `gitdir: ${posix.join(cwd, '.git', 'worktrees', id)}\n`
      )
      writeMarkerFile(
        join(fixtureReadable(cwd), '.git', 'worktrees', id, 'gitdir'),
        `${posix.join(linuxWorktree, '.git')}\n`
      )
    }
  }
  const unc = (linuxPath: string): string => `//wsl.localhost/${DISTRO}${linuxPath}`
  // This process reads the fixture's "distro" directly; the verdict gets the share path.
  const verdict = vi.fn((share: string, distro: string) =>
    windowsGitWorktreeVerdict(fixtureReadable(wslUncPathToLinux(share, distro) ?? share), distro)
  )

  const scopeWith = async (running: boolean) => {
    const catalog = { repos: [repo], folderWorkspaces: [], projectGroups: [] }
    const drives = await readWslMoveSourceDrives(
      { windowsGitVerdict: verdict, isDistroRunning: async () => running },
      catalog,
      { distro: DISTRO }
    )
    return collectWslMoveScope(catalog, DISTRO, drives)
  }

  beforeEach(() => {
    verdict.mockClear()
    root = realpathSync(mkdtempSync(join(tmpdir(), 'wsl-unc-worktrees-')))
    windowsHost = process.platform === 'win32'
    linuxRoot = windowsHost ? '/wsl-fixture' : root
    const main = join(root, 'main')
    execFileSync('git', ['init', '-q', '-b', 'main', main])
    git(
      main,
      '-c',
      'user.name=t',
      '-c',
      'user.email=t@t',
      'commit',
      '-q',
      '--allow-empty',
      '-m',
      'i'
    )
    git(main, 'worktree', 'add', '-q', join(root, 'wt'))
    // What Git for Windows writes for a repo opened at `\\wsl.localhost\Ubuntu\…`.
    writeMarkerFile(
      join(root, 'wt/.git'),
      `gitdir: ${unc(fixtureLinux('main/.git/worktrees/wt'))}\n`
    )
    writeMarkerFile(join(main, '.git/worktrees/wt/gitdir'), `${unc(fixtureLinux('wt/.git'))}\n`)
    repo = {
      id: 'app',
      path: toWindowsWslUncPath(fixtureLinux('main'), DISTRO),
      displayName: 'app',
      badgeColor: '#000',
      addedAt: 0
    }
  })

  afterEach(() => rmSync(root, { recursive: true, force: true }))

  it('is refused until Repair, then moves', async () => {
    expect((await scopeWith(true)).refused).toEqual([
      { kind: 'repo', id: 'app', reason: 'windows-git-worktrees' }
    ])
    const result = await repairWslMoveWindowsGitWorktrees(
      {
        isDistroRunning: async () => true,
        readablePath: (linuxPath) => fixtureReadable(linuxPath),
        runHostGit: async (_distro, cwd, args) => {
          const actualArgs = args.map((arg) =>
            arg === linuxRoot || arg.startsWith(`${linuxRoot}/`) ? fixtureReadable(arg) : arg
          )
          const stdout = git(fixtureReadable(cwd), ...actualArgs)
          rewriteRepairLinks(cwd, args)
          return { ok: true, stdout }
        }
      },
      { repoPath: repo.path, distro: DISTRO, mappedDrives: [] }
    )
    expect(result).toEqual({ outcome: 'repaired', repaired: 1 })
    expect(readFileSync(join(root, 'wt/.git'), 'utf8').trim()).toBe(
      `gitdir: ${fixtureLinux('main/.git/worktrees/wt')}`
    )
    expect(await scopeWith(true)).toEqual({ repoIds: ['app'], folderWorkspaceIds: [], refused: [] })
  })

  it('reads nothing through the share of a stopped distro, and keeps the repo here', async () => {
    expect((await scopeWith(false)).refused).toEqual([
      { kind: 'repo', id: 'app', reason: 'git-unreadable' }
    ])
    expect(verdict).not.toHaveBeenCalled()
  })
})
