import { execFileSync } from 'node:child_process'
import { availableParallelism } from 'node:os'
import { join, basename } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { resolveGitCommonDir } from '../../electron-installation/shared-dist-cache/shared-electron-dist-cache.mjs'
import {
  acquireHeavyCommandSlot,
  createVitestSlotChooser
} from '../heavy-commands/heavy-command-slot.mjs'
import {
  estimateTypecheckSlot,
  MOBILE_TYPECHECK_PROJECTS,
  TYPECHECK_PROJECTS
} from '../../typecheck/project-execution/typecheck-project-plan.mjs'
import { supportsTsrs } from '../../typecheck/project-execution/tsrs-typecheck-compiler.mjs'

export { workerCount } from '../heavy-commands/heavy-command-slot.mjs'

export function typecheckHeavySlot(projectConfigs, labelPrefix = 'check:changed typecheck') {
  const all = [...TYPECHECK_PROJECTS, ...MOBILE_TYPECHECK_PROJECTS]
  const selected = projectConfigs
    .map((config) => all.find((project) => project.config === config))
    .filter(Boolean)
  if (selected.length === 0) {
    return undefined
  }
  const compiler = supportsTsrs() ? 'tsrs' : 'bun'
  const estimate = estimateTypecheckSlot(selected, { compiler })
  const names = projectConfigs.map((config) => basename(config, '.json')).join(', ')
  return {
    label: `${labelPrefix} (${names})`,
    reserveMiB: estimate.reserveMiB,
    rampMs: estimate.rampMs
  }
}

export function unitTestHeavySlot({ useRelated, maxWorkers, explicitFileCount }) {
  return {
    label: useRelated ? 'check:changed unit tests (related)' : 'check:changed unit tests',
    chooseNeed: createVitestSlotChooser({
      explicitMaxWorkers: maxWorkers ? Number(maxWorkers) : null,
      explicitFileCount,
      // Keep check:changed's original cpus - 1 ceiling (not standalone Vitest's Windows cap of 4).
      maxWorkers: Math.max(1, availableParallelism() - 1)
    })
  }
}

const MAIN_BLOCKING_RATCHET_NAMES = new Set([
  'main-sync-fs-ratchet',
  'main-blocking-api-ratchet',
  'main-blocking-helper-ratchet'
])

export function extraCheckHeavySlot(checkName) {
  if (checkName === 'e2e-typecheck-ratchet') {
    return { label: `check:changed ${checkName}`, reserveMiB: 2048, rampMs: 15_000 }
  }
  if (
    checkName === 'main-blocking-helper-ratchet' ||
    checkName.startsWith('main-blocking ratchets (')
  ) {
    // Measured process-tree peak: helper 3943 MiB/33s, merged 3342 MiB/26s on Windows.
    return { label: `check:changed ${checkName}`, reserveMiB: 4000, rampMs: 33_000 }
  }
  if (MAIN_BLOCKING_RATCHET_NAMES.has(checkName)) {
    // Measured process-tree peak: sync-fs 3502 MiB/10s, blocking-api 3454 MiB/13s on Windows.
    return { label: `check:changed ${checkName}`, reserveMiB: 3600, rampMs: 13_000 }
  }
  if (checkName === 'runtime-electron-ratchet') {
    // Measured process-tree peak: 2683 MiB/3.2s on Windows.
    return { label: `check:changed ${checkName}`, reserveMiB: 2800, rampMs: 4_000 }
  }
  if (checkName === 'rpc params catalog') {
    // Measured process-tree peak: 1122 MiB/1.9s on Windows.
    return { label: `check:changed ${checkName}`, reserveMiB: 1200, rampMs: 2_000 }
  }
  return undefined
}

export async function runTaskWithHeavySlot(
  task,
  { root, env, runProcess: execute, stepTimeoutMs, onFailure }
) {
  const runProcess = (spec) => execute({ ...spec, maxOutputBytes: Infinity })
  const failures = []
  const timeoutMs = stepTimeoutMs || null
  let slot = null
  let stepEnv = env
  let startedAt = performance.now()
  try {
    if (task.heavySlot && !env?.CI) {
      // Wait time for memory must not count against the step's own timeout.
      slot = await acquireHeavyCommandSlot({ root, ...task.heavySlot, env })
      stepEnv = { ...env, ...slot.env }
    }
    startedAt = performance.now()
    for (const steps of task.groups ?? [task.steps]) {
      for (const { program, args, label = args?.[0], independent, run, heavySlot } of steps) {
        let output
        let stepSlot = null
        let activeEnv = stepEnv
        try {
          if (!slot && heavySlot && !env?.CI) {
            // Acquire and release per Vitest step so each chunk re-reads memory and gets a fresh ramp.
            stepSlot = await acquireHeavyCommandSlot({ root, ...heavySlot, env })
            activeEnv = { ...env, ...stepSlot.env }
          }
          const result = await (run
            ? run({ root, env: activeEnv, runProcess, timeoutMs, slot: slot ?? stepSlot })
            : runProcess({ program, args, cwd: root, env: activeEnv, timeoutMs }))
          if (result.code === 0 && !result.timedOut) {
            continue
          }
          output = result.stdout + result.stderr
          if (result.timedOut) {
            output += `\nTimed out after ${stepTimeoutMs / 60_000} min; pass --timeout=<minutes> to extend.`
          }
          output ||= `exited with code ${result.code}`
        } catch (error) {
          output = error.message ?? String(error)
        } finally {
          stepSlot?.release()
        }
        const failure = [label, output].filter(Boolean).join('\n')
        failures.push(failure)
        onFailure?.(failure)
        if (!independent) {
          break
        }
      }
    }
  } catch (error) {
    const failure = [task.name, error.message ?? String(error)].filter(Boolean).join('\n')
    failures.push(failure)
    onFailure?.(failure)
  } finally {
    slot?.release()
  }
  return {
    task,
    ok: failures.length === 0,
    output: failures.join('\n'),
    elapsed: `${((performance.now() - startedAt) / 1000).toFixed(1)}s`
  }
}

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
