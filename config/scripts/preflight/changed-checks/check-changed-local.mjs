import { execFileSync } from 'node:child_process'
import { availableParallelism, freemem } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { resolveGitCommonDir } from '../../electron-installation/shared-dist-cache/shared-electron-dist-cache.mjs'

export function branchStart(root) {
  const git = (...args) =>
    execFileSync('git', args, {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      windowsHide: true
    }).trim()
  try {
    const branch = git('symbolic-ref', '--quiet', 'HEAD')
    if (branch === 'refs/heads/main') {
      return null
    }
    // A truncated reflog must never turn an arbitrary recent commit into our base.
    const oldest = git('reflog', 'show', '-n', '1024', '--format=%H %gs', branch).split('\n').at(-1)
    const start = /^([a-f0-9]+) branch: Created from /.exec(oldest)?.[1]
    if (!start) {
      return null
    }
    git('merge-base', '--is-ancestor', start, 'HEAD')
    return start
  } catch {
    return null
  }
}

export function workerCount(free = freemem(), cpus = availableParallelism()) {
  return Math.max(0, Math.min(Math.max(1, cpus - 1), Math.floor((free / 1024 ** 2 - 3072) / 800)))
}

export async function testWorkers(timeoutMs) {
  const start = performance.now()
  let count = workerCount()
  if (!count) {
    console.log('Waiting for 800 MiB of test memory above the 3 GiB reserve…')
  }
  while (!count) {
    if (timeoutMs && performance.now() - start >= timeoutMs) {
      throw new Error(
        'Timed out waiting for free test memory. Close other programs or set --maxWorkers=<n>.'
      )
    }
    await delay(2000)
    count = workerCount()
  }
  return String(count)
}

export async function inCheckQueue(root, run) {
  const { tryHoldLock } = await import('../../component-fixtures/fixture-locks.mjs')
  const file = join(resolveGitCommonDir(root), 'orca-check-changed.lock')
  let lock = tryHoldLock(file)
  if (!lock) {
    console.log('Waiting for another worktree’s checks…')
  }
  while (!lock) {
    await delay(1000)
    lock = tryHoldLock(file)
  }
  try {
    return await run()
  } finally {
    lock.release()
  }
}
