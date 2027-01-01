import { spawn } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { afterEach, beforeEach, expect, it } from 'vitest'
import {
  acquireHeavyCommandSlot,
  createVitestSlotChooser,
  HEAVY_SLOT_ENV,
  parseDarwinAvailableMemory,
  readAvailableMemoryBytes,
  RESERVE_MEMORY_MIB
} from './heavy-command-slot.mjs'
import {
  applyMaxWorkersArg,
  parseMaxWorkersOption
} from '../../test-runtime/execution-policy/vitest-run-filters.mjs'

const MODULE_URL = new URL('./heavy-command-slot.mjs', import.meta.url).href
const MIB = 1024 ** 2

let tempDir
let children

beforeEach(() => {
  tempDir = mkdtempSync(join(tmpdir(), 'orca-heavy-slot-test-'))
  children = []
})

afterEach(async () => {
  for (const child of children) {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill('SIGKILL')
      await new Promise((resolve) => child.once('exit', resolve))
    }
  }
  rmSync(tempDir, { recursive: true, force: true })
})

function spawnSlotWorker({
  label,
  reserveMiB,
  rampMs = 60_000,
  freeMiB,
  totalMiB,
  idleGraceMs,
  logIntervalMs = 60_000,
  releaseFile,
  env = {}
}) {
  const script = `
    import { existsSync, writeFileSync } from 'node:fs'
    import { setTimeout as delay } from 'node:timers/promises'
    import { acquireHeavyCommandSlot } from ${JSON.stringify(MODULE_URL)}
    const slot = await acquireHeavyCommandSlot({
      root: ${JSON.stringify(tempDir)},
      slotDir: ${JSON.stringify(join(tempDir, 'slots'))},
      label: ${JSON.stringify(label)},
      reserveMiB: ${reserveMiB},
      rampMs: ${rampMs},
      ${idleGraceMs === undefined ? '' : `idleGraceMs: ${idleGraceMs},`}
      readFreeBytes: () => ${freeMiB * MIB},
      readTotalBytes: () => ${totalMiB * MIB},
      pollIntervalMs: 40,
      logIntervalMs: ${logIntervalMs},
      timeoutMs: 15_000,
      log: (line) => console.log('LOG:' + line)
    })
    console.log('ACQUIRED:' + JSON.stringify({ inherited: slot.inherited, skipped: slot.skipped, token: slot.token }))
    while (!existsSync(${JSON.stringify(releaseFile)})) {
      await delay(25)
    }
    slot.release()
    console.log('RELEASED')
  `
  const lines = []
  let resolveAcquired
  const acquired = new Promise((resolve, reject) => {
    resolveAcquired = { resolve, reject }
  })
  const child = spawn(process.execPath, ['--input-type=module', '-e', script], {
    env: { ...process.env, CI: '', ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true
  })
  children.push(child)
  let stderr = ''
  let stdoutBuf = ''
  child.stderr.on('data', (chunk) => {
    stderr += chunk.toString('utf8')
  })
  child.stdout.on('data', (chunk) => {
    stdoutBuf += chunk.toString('utf8')
    let newline
    while ((newline = stdoutBuf.indexOf('\n')) !== -1) {
      const line = stdoutBuf.slice(0, newline).trim()
      stdoutBuf = stdoutBuf.slice(newline + 1)
      lines.push(line)
      if (line.startsWith('ACQUIRED:')) {
        resolveAcquired.resolve(JSON.parse(line.slice('ACQUIRED:'.length)))
      }
    }
  })
  child.once('exit', (code, signal) => {
    if (!lines.some((line) => line.startsWith('ACQUIRED:'))) {
      resolveAcquired.reject(
        new Error(`child exited before acquire (${code}/${signal}): ${stderr}`)
      )
    }
  })
  return { child, acquired, lines, stderr: () => stderr }
}

async function waitForFile(file, timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    if (existsSync(file)) {
      return
    }
    await delay(20)
  }
  throw new Error(`Timed out waiting for ${file}`)
}

async function waitForLine(lines, predicate, timeoutMs = 10_000) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const found = lines.find(predicate)
    if (found) {
      return found
    }
    await delay(20)
  }
  throw new Error(`Timed out waiting for line; saw: ${lines.join(' | ')}`)
}

it('admits only one of two concurrent applicants when pending un-ramped reserve consumes free memory', async () => {
  const slotDir = join(tempDir, 'slots')
  const releaseA = join(tempDir, 'release-a')
  const releaseB = join(tempDir, 'release-b')
  const totalMiB = 32_768
  // Enough for one 3072 MiB command above the 3072 MiB reserve, not two while the first is still ramping.
  const freeMiB = RESERVE_MEMORY_MIB + 4096

  const first = spawnSlotWorker({
    label: 'worker-a',
    reserveMiB: 3072,
    freeMiB,
    totalMiB,
    releaseFile: releaseA
  })
  const firstAcquired = await first.acquired
  expect(firstAcquired.inherited).toBe(false)

  const second = spawnSlotWorker({
    label: 'worker-b',
    reserveMiB: 3072,
    freeMiB,
    totalMiB,
    releaseFile: releaseB
  })
  const waitLog = await waitForLine(second.lines, (line) => line.startsWith('LOG:[memory-queue]'))
  expect(waitLog).toContain('worker-a')
  expect(second.lines.some((line) => line.startsWith('ACQUIRED:'))).toBe(false)

  writeFileSync(releaseA, '')
  await new Promise((resolve) => first.child.once('exit', resolve))
  const secondAcquired = await second.acquired
  expect(secondAcquired.inherited).toBe(false)
  expect(secondAcquired.token).not.toBe(firstAcquired.token)

  writeFileSync(releaseB, '')
  await new Promise((resolve) => second.child.once('exit', resolve))
  expect(existsSync(join(slotDir, `${firstAcquired.token}.lock`))).toBe(false)
  expect(existsSync(join(slotDir, `${secondAcquired.token}.lock`))).toBe(false)
})

it('reclaims a slot automatically after its holder is forcibly killed', async () => {
  const slotDir = join(tempDir, 'slots')
  const releaseA = join(tempDir, 'release-kill-a')
  const releaseB = join(tempDir, 'release-kill-b')
  const totalMiB = 32_768
  const freeMiB = RESERVE_MEMORY_MIB + 4096

  const holder = spawnSlotWorker({
    label: 'doomed-holder',
    reserveMiB: 3072,
    freeMiB,
    totalMiB,
    releaseFile: releaseA
  })
  const holderAcquired = await holder.acquired

  const waiter = spawnSlotWorker({
    label: 'waiting-runner',
    reserveMiB: 3072,
    freeMiB,
    totalMiB,
    releaseFile: releaseB
  })
  await waitForLine(waiter.lines, (line) => line.startsWith('LOG:[memory-queue]'))

  holder.child.kill('SIGKILL')
  await new Promise((resolve) => holder.child.once('exit', resolve))

  const waiterAcquired = await waiter.acquired
  expect(waiterAcquired.inherited).toBe(false)
  expect(existsSync(join(slotDir, `${holderAcquired.token}.lock`))).toBe(false)
  expect(existsSync(join(slotDir, `${holderAcquired.token}.json`))).toBe(false)

  writeFileSync(releaseB, '')
  await new Promise((resolve) => waiter.child.once('exit', resolve))
})

it('lets a child with a live slot token pass through and forces a stale token to re-acquire', async () => {
  const slotDir = join(tempDir, 'slots')
  const releaseParent = join(tempDir, 'release-parent')
  const releaseChild = join(tempDir, 'release-child')
  const releaseStale = join(tempDir, 'release-stale')
  const totalMiB = 32_768
  const freeMiB = RESERVE_MEMORY_MIB + 4096

  const parent = spawnSlotWorker({
    label: 'parent',
    reserveMiB: 3072,
    freeMiB,
    totalMiB,
    releaseFile: releaseParent
  })
  const parentAcquired = await parent.acquired

  const liveChild = spawnSlotWorker({
    label: 'child-live',
    reserveMiB: 3072,
    freeMiB,
    totalMiB,
    releaseFile: releaseChild,
    env: { [HEAVY_SLOT_ENV]: parentAcquired.token }
  })
  const childAcquired = await liveChild.acquired
  expect(childAcquired.inherited).toBe(true)
  expect(childAcquired.token).toBe(parentAcquired.token)
  writeFileSync(releaseChild, '')
  await new Promise((resolve) => liveChild.child.once('exit', resolve))

  writeFileSync(releaseParent, '')
  await new Promise((resolve) => parent.child.once('exit', resolve))

  const staleChild = spawnSlotWorker({
    label: 'child-stale',
    reserveMiB: 3072,
    freeMiB: RESERVE_MEMORY_MIB + 4096,
    totalMiB,
    releaseFile: releaseStale,
    env: { [HEAVY_SLOT_ENV]: parentAcquired.token }
  })
  const staleAcquired = await staleChild.acquired
  expect(staleAcquired.inherited).toBe(false)
  expect(staleAcquired.token).not.toBe(parentAcquired.token)
  const record = JSON.parse(readFileSync(join(slotDir, `${staleAcquired.token}.json`), 'utf8'))
  expect(record.label).toBe('child-stale')
  writeFileSync(releaseStale, '')
  await new Promise((resolve) => staleChild.child.once('exit', resolve))

  await waitForFile(releaseStale)
})

it('admits a single command on a small machine whose usable RAM is below its reserve', async () => {
  const slot = await acquireHeavyCommandSlot({
    root: tempDir,
    slotDir: join(tempDir, 'slots'),
    label: 'small-host-job',
    reserveMiB: 5120,
    env: { CI: '' },
    readTotalBytes: () => 6144 * MIB,
    readFreeBytes: () => 1500 * MIB,
    timeoutMs: 2000,
    log: () => {}
  })
  try {
    expect(slot.skipped).toBe(false)
    expect(slot.inherited).toBe(false)
    expect(slot.token).toBeTruthy()
  } finally {
    slot.release()
  }
})

it('uses macOS memory_pressure percentage and skips queueing when unreadable', async () => {
  const totalBytes = 32 * 1024 * MIB
  expect(parseDarwinAvailableMemory('System-wide memory free percentage: 45%\n', totalBytes)).toBe(
    Math.round(totalBytes * 0.45)
  )
  expect(
    await readAvailableMemoryBytes({
      platform: 'darwin',
      totalBytes,
      freeBytes: 500 * MIB,
      runMemoryPressure: async () => 'System-wide memory free percentage: 50%\n'
    })
  ).toBe(Math.round(totalBytes * 0.5))
  expect(
    await readAvailableMemoryBytes({
      platform: 'darwin',
      totalBytes,
      freeBytes: 500 * MIB,
      runMemoryPressure: async () => {
        throw new Error('timed out')
      }
    })
  ).toBeNull()

  const logs = []
  const slot = await acquireHeavyCommandSlot({
    root: tempDir,
    slotDir: join(tempDir, 'slots'),
    label: 'darwin-fallback',
    reserveMiB: 2048,
    env: { CI: '' },
    readAvailableBytes: async () => null,
    log: (line) => logs.push(line)
  })
  expect(slot.skipped).toBe(true)
  expect(logs[0]).toContain('Could not read available memory')
})

it('runs without queueing when the slot directory is read-only or permission denied', async () => {
  const logs = []
  const slot = await acquireHeavyCommandSlot({
    root: tempDir,
    slotDir: join(tempDir, 'readonly-slots'),
    label: 'readonly-job',
    reserveMiB: 2048,
    env: { CI: '' },
    readFreeBytes: () => 16_000 * MIB,
    prepareSlotDir: () => {
      throw Object.assign(new Error('permission denied'), { code: 'EACCES' })
    },
    log: (line) => logs.push(line)
  })
  expect(slot.skipped).toBe(true)
  expect(logs[0]).toContain('not writable')

  await expect(
    acquireHeavyCommandSlot({
      root: tempDir,
      slotDir: join(tempDir, 'broken-slots'),
      label: 'broken-job',
      reserveMiB: 2048,
      env: { CI: '' },
      readFreeBytes: () => 16_000 * MIB,
      prepareSlotDir: () => {
        throw Object.assign(new Error('boom'), { code: 'ENOSPC' })
      },
      log: () => {}
    })
  ).rejects.toThrow('boom')
})

it('parses percent maxWorkers and replaces in place before -- without duplicates', () => {
  expect(parseMaxWorkersOption(['run', '--maxWorkers=50%'], 12)).toBe(6)
  expect(parseMaxWorkersOption(['run', '--max-workers', '25%'], 12)).toBe(3)
  expect(applyMaxWorkersArg(['run', '--maxWorkers=50%', '--', 'a.test.ts'], 2)).toEqual([
    'run',
    '--maxWorkers=2',
    '--',
    'a.test.ts'
  ])
  expect(applyMaxWorkersArg(['run', '--maxWorkers', '50%', '--', 'a.test.ts'], 2)).toEqual([
    'run',
    '--maxWorkers=2',
    '--',
    'a.test.ts'
  ])
  expect(applyMaxWorkersArg(['run', '--', 'a.test.ts'], 2)).toEqual([
    'run',
    '--maxWorkers=2',
    '--',
    'a.test.ts'
  ])
})

it('admits a single Vitest run in 1-worker mode after idle grace when other apps hold memory', async () => {
  const logs = []
  let clock = 0
  const slot = await acquireHeavyCommandSlot({
    root: tempDir,
    slotDir: join(tempDir, 'slots'),
    label: 'pnpm test (low-mem)',
    chooseNeed: createVitestSlotChooser({ maxWorkers: 4 }),
    env: { CI: '' },
    // 8 GiB machine with only 1.5 GiB free — below 3 GiB reserve + 1.6 GiB minimum.
    readTotalBytes: () => 8192 * MIB,
    readFreeBytes: () => 1536 * MIB,
    idleGraceMs: 300,
    pollIntervalMs: 10,
    timeoutMs: 10_000,
    now: () => (clock += 100),
    log: (line) => logs.push(line)
  })
  try {
    expect(slot.skipped).toBe(false)
    expect(slot.meta).toEqual({ workers: 1, reservedWorkers: 1, shrunk: true })
    expect(logs.some((line) => line.includes('minimal mode (1 worker)'))).toBe(true)
  } finally {
    slot.release()
  }
})

it('admits only one of two simultaneous low-memory waiters after idle grace', async () => {
  const releaseA = join(tempDir, 'release-grace-a')
  const releaseB = join(tempDir, 'release-grace-b')
  const totalMiB = 8192
  const freeMiB = 1536

  const first = spawnSlotWorker({
    label: 'grace-a',
    reserveMiB: 2048,
    freeMiB,
    totalMiB,
    idleGraceMs: 150,
    logIntervalMs: 40,
    releaseFile: releaseA
  })
  const second = spawnSlotWorker({
    label: 'grace-b',
    reserveMiB: 2048,
    freeMiB,
    totalMiB,
    idleGraceMs: 150,
    logIntervalMs: 40,
    releaseFile: releaseB
  })

  const winner = await Promise.race([
    first.acquired.then(() => ({ name: 'a', worker: first, other: second, release: releaseA })),
    second.acquired.then(() => ({ name: 'b', worker: second, other: first, release: releaseB }))
  ])
  const winnerLabel = winner.name === 'a' ? 'grace-a' : 'grace-b'
  const otherWaitLog = await waitForLine(
    winner.other.lines,
    (line) => line.startsWith('LOG:[memory-queue] Waiting') && line.includes(winnerLabel)
  )
  expect(otherWaitLog).toContain(winnerLabel)
  expect(winner.worker.lines.some((line) => line.includes('minimal mode'))).toBe(true)
  expect(winner.other.lines.some((line) => line.startsWith('ACQUIRED:'))).toBe(false)

  // Releasing the winner lets the second waiter enter its own idle grace and finish.
  writeFileSync(winner.release, '')
  await new Promise((resolve) => winner.worker.child.once('exit', resolve))
  await winner.other.acquired
  writeFileSync(winner.name === 'a' ? releaseB : releaseA, '')
  await new Promise((resolve) => winner.other.child.once('exit', resolve))
})
