import { execFile } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  unlinkSync,
  writeFileSync
} from 'node:fs'
import { availableParallelism, freemem, totalmem } from 'node:os'
import { basename, join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { promisify } from 'node:util'
import { tryHoldLock } from '../../component-fixtures/fixture-locks.mjs'
import { resolveGitCommonDir } from '../../electron-installation/shared-dist-cache/shared-electron-dist-cache.mjs'

const execFileAsync = promisify(execFile)

export const RESERVE_MEMORY_MIB = 3072
export const WORKER_MEMORY_MIB = 800
export const VITEST_BASE_MEMORY_MIB = 800
export const VITEST_RAMP_MS = 26_000
export const DEFAULT_WAIT_TIMEOUT_MS = 30 * 60_000
export const IDLE_PRESSURE_GRACE_MS = 30_000
export const HEAVY_SLOT_ENV = 'ORCA_HEAVY_COMMAND_SLOT'

const POLL_INTERVAL_MS = 1_000
const LOG_INTERVAL_MS = 30_000
const COORDINATOR_BUSY_MS = 2_000
const MEMORY_PRESSURE_TIMEOUT_MS = 1_000
const COORDINATOR_LOCK_NAME = 'coordinator.lock'
const SLOT_DIR_NAME = 'orca-heavy-slots'
const BYTES_PER_MIB = 1024 ** 2
const TOKEN_PATTERN = /^[a-zA-Z0-9-]+$/
const SQLITE_READONLY = 8
const UNWRITABLE_FS_CODES = new Set(['EACCES', 'EPERM', 'EROFS'])

// Match src/main/memory/host-memory.ts: os.freemem() on macOS omits reclaimable memory.
export function parseDarwinAvailableMemory(stdout, totalBytes) {
  const match = /System-wide memory free percentage:\s*(\d+)%/.exec(stdout)
  const percentage = Number.parseInt(match?.[1] ?? '', 10)
  if (!Number.isFinite(percentage) || percentage < 0 || percentage > 100 || totalBytes <= 0) {
    return null
  }
  return Math.round((totalBytes * percentage) / 100)
}

export async function readAvailableMemoryBytes({
  platform = process.platform,
  totalBytes = totalmem(),
  freeBytes = freemem(),
  runMemoryPressure = async () => {
    const { stdout } = await execFileAsync('/usr/bin/memory_pressure', ['-Q'], {
      timeout: MEMORY_PRESSURE_TIMEOUT_MS,
      maxBuffer: 64 * 1024,
      env: { ...process.env, LC_ALL: 'C', LANG: 'C' },
      windowsHide: true
    })
    return stdout
  }
} = {}) {
  if (platform !== 'darwin') {
    return freeBytes
  }
  try {
    const stdout = await runMemoryPressure()
    const parsed = parseDarwinAvailableMemory(stdout, totalBytes)
    if (parsed === null) {
      return null
    }
    return Math.min(totalBytes, Math.max(freeBytes, parsed))
  } catch {
    return null
  }
}

export function isUnwritableSlotError(error) {
  if (!error || typeof error !== 'object') {
    return false
  }
  return UNWRITABLE_FS_CODES.has(error.code) || error.errcode === SQLITE_READONLY
}

export function workerCount(freeBytes = freemem(), cpus = availableParallelism()) {
  return Math.max(
    0,
    Math.min(
      Math.max(1, cpus - 1),
      Math.floor((freeBytes / BYTES_PER_MIB - RESERVE_MEMORY_MIB) / WORKER_MEMORY_MIB)
    )
  )
}

export function vitestReserveMiB(workers) {
  return VITEST_BASE_MEMORY_MIB + Math.max(1, workers) * WORKER_MEMORY_MIB
}

export function fitVitestWorkers(availableMiB, maxWorkers) {
  return Math.min(
    maxWorkers,
    Math.floor((availableMiB - VITEST_BASE_MEMORY_MIB) / WORKER_MEMORY_MIB)
  )
}

export function defaultVitestMaxWorkers(
  platform = process.platform,
  cpus = availableParallelism()
) {
  return platform === 'win32' ? 4 : Math.max(1, Math.min(6, Math.floor(cpus / 2)))
}

export function createVitestSlotChooser({
  explicitMaxWorkers = null,
  explicitFileCount = null,
  maxWorkers = defaultVitestMaxWorkers()
} = {}) {
  const fileCap =
    typeof explicitFileCount === 'number' && explicitFileCount > 0 ? explicitFileCount : null
  const capWorkers = (count) => (fileCap !== null ? Math.min(count, fileCap) : count)

  if (explicitMaxWorkers !== null) {
    const reservedWorkers = Math.max(1, capWorkers(explicitMaxWorkers))
    const needMiB = vitestReserveMiB(reservedWorkers)
    return ({ availableMiB, maxAdmissibleMiB, activeSlots }) => {
      if (activeSlots.length === 0 && needMiB > maxAdmissibleMiB) {
        return {
          admit: true,
          needMiB,
          reserveMiB: needMiB,
          rampMs: VITEST_RAMP_MS,
          meta: { workers: explicitMaxWorkers, reservedWorkers }
        }
      }
      const effectiveNeed = Math.min(needMiB, Math.max(1, maxAdmissibleMiB))
      return {
        admit: availableMiB >= effectiveNeed,
        needMiB: effectiveNeed,
        reserveMiB: needMiB,
        rampMs: VITEST_RAMP_MS,
        meta: { workers: explicitMaxWorkers, reservedWorkers }
      }
    }
  }

  const ceiling = Math.max(1, capWorkers(maxWorkers))
  const minNeedMiB = vitestReserveMiB(1)
  return ({ availableMiB, maxAdmissibleMiB, activeSlots }) => {
    if (activeSlots.length === 0 && minNeedMiB > maxAdmissibleMiB) {
      return {
        admit: true,
        needMiB: minNeedMiB,
        reserveMiB: minNeedMiB,
        rampMs: VITEST_RAMP_MS,
        meta: { workers: 1, reservedWorkers: 1 }
      }
    }
    if (!Number.isFinite(availableMiB)) {
      return {
        admit: true,
        needMiB: vitestReserveMiB(ceiling),
        reserveMiB: vitestReserveMiB(ceiling),
        rampMs: VITEST_RAMP_MS,
        meta: { workers: ceiling, reservedWorkers: ceiling }
      }
    }
    const fit = fitVitestWorkers(availableMiB, ceiling)
    if (fit >= 1) {
      const reserveMiB = vitestReserveMiB(fit)
      return {
        admit: true,
        needMiB: reserveMiB,
        reserveMiB,
        rampMs: VITEST_RAMP_MS,
        meta: { workers: fit, reservedWorkers: fit, shrunk: fit < ceiling }
      }
    }
    return {
      admit: false,
      needMiB: minNeedMiB,
      reserveMiB: minNeedMiB,
      rampMs: VITEST_RAMP_MS,
      meta: { workers: 1, reservedWorkers: 1 }
    }
  }
}

function resolveSlotDir(root) {
  try {
    return join(resolveGitCommonDir(root), SLOT_DIR_NAME)
  } catch {
    return null
  }
}

function safeUnlink(file) {
  try {
    unlinkSync(file)
  } catch {
    // Another process may already have swept it, or Windows may still be closing a handle.
  }
}

function readSlotRecord(recordFile) {
  try {
    const parsed = JSON.parse(readFileSync(recordFile, 'utf8'))
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed
    }
  } catch {
    // Missing or unreadable metadata: keep the live lock in view without guessing its reserve.
  }
  return null
}

function inspectAndSweepSlots(slotDir) {
  const active = []
  let entries
  try {
    entries = readdirSync(slotDir)
  } catch {
    return active
  }
  for (const name of entries) {
    if (!name.endsWith('.lock') || name === COORDINATOR_LOCK_NAME) {
      continue
    }
    const id = name.slice(0, -'.lock'.length)
    const lockFile = join(slotDir, name)
    const recordFile = join(slotDir, `${id}.json`)
    const probe = tryHoldLock(lockFile, 0)
    if (probe) {
      // Lock acquired means its owner exited (even on SIGKILL); release before unlinking on Windows.
      probe.release()
      safeUnlink(recordFile)
      safeUnlink(lockFile)
      continue
    }
    const record = readSlotRecord(recordFile)
    active.push({
      id,
      label: typeof record?.label === 'string' ? record.label : id,
      worktree: typeof record?.worktree === 'string' ? record.worktree : 'unknown',
      reserveMiB:
        typeof record?.reserveMiB === 'number' && Number.isFinite(record.reserveMiB)
          ? Math.max(0, record.reserveMiB)
          : 0,
      rampMs:
        typeof record?.rampMs === 'number' && Number.isFinite(record.rampMs)
          ? Math.max(0, record.rampMs)
          : 0,
      startedAt:
        typeof record?.startedAt === 'number' && Number.isFinite(record.startedAt)
          ? record.startedAt
          : 0
    })
  }
  return active
}

export function pendingReserveMiB(activeSlots, now) {
  let sum = 0
  for (const slot of activeSlots) {
    if (slot.reserveMiB > 0 && now - slot.startedAt < slot.rampMs) {
      sum += slot.reserveMiB
    }
  }
  return sum
}

export function evaluateSlotAdmission({
  reserveMiB,
  freeMiB,
  totalMiB,
  activeSlots,
  now,
  reserveFloorMiB = RESERVE_MEMORY_MIB
}) {
  const pendingMiB = pendingReserveMiB(activeSlots, now)
  const maxAdmissibleMiB = Math.max(0, totalMiB - reserveFloorMiB)
  const availableMiB = freeMiB - pendingMiB - reserveFloorMiB
  // On a small host whose total memory minus the reserve cannot fit this command, run it alone rather than hanging.
  if (activeSlots.length === 0 && reserveMiB > maxAdmissibleMiB) {
    return {
      admit: true,
      needMiB: reserveMiB,
      pendingMiB,
      availableMiB,
      maxAdmissibleMiB
    }
  }
  const effectiveNeedMiB = Math.min(reserveMiB, Math.max(1, maxAdmissibleMiB))
  return {
    admit: availableMiB >= effectiveNeedMiB,
    needMiB: effectiveNeedMiB,
    pendingMiB,
    availableMiB,
    maxAdmissibleMiB
  }
}

function hasLiveInheritedSlot(slotDir, env) {
  const token = env?.[HEAVY_SLOT_ENV]
  if (typeof token !== 'string' || !TOKEN_PATTERN.test(token)) {
    return null
  }
  const lockFile = join(slotDir, `${token}.lock`)
  // Avoid creating a phantom empty SQLite file for a stale or forged token.
  if (!existsSync(lockFile)) {
    return null
  }
  const probe = tryHoldLock(lockFile, 0)
  if (probe === null) {
    return token
  }
  probe.release()
  return null
}

function formatWaitMessage({ label, needMiB, freeMiB, pendingMiB, reserveFloorMiB, activeSlots }) {
  const holders =
    activeSlots.length > 0
      ? activeSlots
          .map((slot) => `[${slot.worktree}] ${slot.label} ${Math.round(slot.reserveMiB)} MiB`)
          .join(', ')
      : 'other programs on this computer'
  const pendingPart = pendingMiB > 0 ? `, pending ${Math.round(pendingMiB)} MiB` : ''
  return `[memory-queue] Waiting for ${Math.round(needMiB)} MiB to run "${label}" (free ${Math.round(freeMiB)} MiB, reserve ${Math.round(reserveFloorMiB)} MiB${pendingPart}; held by: ${holders}).`
}

function makeNoOpSlot(extra = {}) {
  return {
    token: null,
    inherited: false,
    skipped: false,
    reserveMiB: 0,
    env: {},
    release() {},
    ...extra
  }
}

export async function acquireHeavyCommandSlot({
  root,
  label,
  reserveMiB = 0,
  rampMs = 0,
  chooseNeed,
  env = process.env,
  slotDir: explicitSlotDir,
  timeoutMs = DEFAULT_WAIT_TIMEOUT_MS,
  idleGraceMs = IDLE_PRESSURE_GRACE_MS,
  pollIntervalMs = POLL_INTERVAL_MS,
  logIntervalMs = LOG_INTERVAL_MS,
  reserveFloorMiB = RESERVE_MEMORY_MIB,
  readFreeBytes,
  readAvailableBytes = readFreeBytes ? undefined : readAvailableMemoryBytes,
  readTotalBytes = totalmem,
  prepareSlotDir = (dir) => mkdirSync(dir, { recursive: true }),
  now = Date.now,
  log = (line) => console.log(line),
  signal
}) {
  const skippedChoice = (freeBytesForChoice = freemem()) => {
    const decision = chooseNeed
      ? chooseNeed({
          availableMiB: Number.POSITIVE_INFINITY,
          maxAdmissibleMiB: Number.POSITIVE_INFINITY,
          freeMiB: freeBytesForChoice / BYTES_PER_MIB,
          pendingMiB: 0,
          activeSlots: []
        })
      : { admit: true, reserveMiB }
    return makeNoOpSlot({
      skipped: true,
      reserveMiB: decision.reserveMiB ?? reserveMiB,
      meta: decision.meta
    })
  }
  const skipUnwritable = (error, freeBytesForChoice) => {
    if (!isUnwritableSlotError(error)) {
      throw error
    }
    log(`[memory-queue] Slot directory is not writable; running "${label}" without queueing.`)
    return skippedChoice(freeBytesForChoice)
  }
  if (env?.CI) {
    return skippedChoice(readFreeBytes?.())
  }
  const slotDir = explicitSlotDir ?? resolveSlotDir(root)
  if (!slotDir) {
    return skippedChoice(readFreeBytes?.())
  }
  let inheritedToken = null
  try {
    inheritedToken = hasLiveInheritedSlot(slotDir, env)
  } catch (error) {
    return skipUnwritable(error, readFreeBytes?.())
  }
  if (inheritedToken) {
    const decision = chooseNeed
      ? chooseNeed({
          availableMiB: Number.POSITIVE_INFINITY,
          maxAdmissibleMiB: Number.POSITIVE_INFINITY,
          freeMiB: (readFreeBytes ?? freemem)() / BYTES_PER_MIB,
          pendingMiB: 0,
          activeSlots: []
        })
      : { admit: true, reserveMiB }
    return makeNoOpSlot({
      token: inheritedToken,
      inherited: true,
      reserveMiB: decision.reserveMiB ?? reserveMiB,
      meta: decision.meta,
      env: { [HEAVY_SLOT_ENV]: inheritedToken }
    })
  }
  try {
    prepareSlotDir(slotDir)
  } catch (error) {
    return skipUnwritable(error, readFreeBytes?.())
  }
  const coordinatorFile = join(slotDir, COORDINATOR_LOCK_NAME)
  const waitStartedAt = now()
  let idleWaitStartedAt = null
  let lastLogAt = null
  const worktree = basename(root)

  while (true) {
    signal?.throwIfAborted()
    // Probe OS availability (e.g. macOS memory_pressure) outside the coordinator lock.
    let sampledFreeBytes
    if (readAvailableBytes) {
      sampledFreeBytes = await readAvailableBytes({ totalBytes: readTotalBytes() })
      if (sampledFreeBytes === null) {
        log(`[memory-queue] Could not read available memory; running "${label}" without queueing.`)
        return skippedChoice()
      }
    }
    let waitStatus = null
    let coordinator
    try {
      coordinator = tryHoldLock(coordinatorFile, COORDINATOR_BUSY_MS)
    } catch (error) {
      return skipUnwritable(error, sampledFreeBytes ?? readFreeBytes?.())
    }
    if (coordinator) {
      try {
        const currentTime = now()
        const activeSlots = inspectAndSweepSlots(slotDir)
        const freeMiB = (sampledFreeBytes ?? readFreeBytes()) / BYTES_PER_MIB
        const totalMiB = readTotalBytes() / BYTES_PER_MIB
        const pendingMiB = pendingReserveMiB(activeSlots, currentTime)
        const maxAdmissibleMiB = Math.max(0, totalMiB - reserveFloorMiB)
        const availableMiB = freeMiB - pendingMiB - reserveFloorMiB

        let decision
        if (chooseNeed) {
          const picked = chooseNeed({
            availableMiB,
            maxAdmissibleMiB,
            freeMiB,
            totalMiB,
            pendingMiB,
            activeSlots,
            reserveFloorMiB
          })
          decision = {
            admit: picked.admit,
            needMiB: picked.needMiB ?? picked.reserveMiB ?? reserveMiB,
            reserveMiB: picked.reserveMiB ?? reserveMiB,
            rampMs: picked.rampMs ?? rampMs,
            meta: picked.meta
          }
        } else {
          const checked = evaluateSlotAdmission({
            reserveMiB,
            freeMiB,
            totalMiB,
            activeSlots,
            now: currentTime,
            reserveFloorMiB
          })
          decision = {
            admit: checked.admit,
            needMiB: checked.needMiB,
            reserveMiB,
            rampMs,
            meta: undefined
          }
        }

        let fallbackReason = null
        if (decision.admit || activeSlots.length > 0) {
          idleWaitStartedAt = null
        } else {
          idleWaitStartedAt ??= currentTime
          // When no other check is holding a slot, admit one in minimal mode after the grace wait.
          if (currentTime - idleWaitStartedAt >= idleGraceMs) {
            decision.admit = true
            if (decision.meta && 'workers' in decision.meta) {
              decision.meta = { workers: 1, reservedWorkers: 1, shrunk: true }
              decision.reserveMiB = vitestReserveMiB(1)
            }
            const note = decision.meta?.workers === 1 ? ' (1 worker)' : ''
            fallbackReason = `[memory-queue] Free memory stayed low (${Math.round(freeMiB)} MiB) with no other check running; starting "${label}" in minimal mode${note}.`
          }
        }

        if (decision.admit) {
          const token = randomUUID()
          const lockFile = join(slotDir, `${token}.lock`)
          const recordFile = join(slotDir, `${token}.json`)
          let lock
          try {
            lock = tryHoldLock(lockFile, 0)
          } catch (error) {
            return skipUnwritable(error, sampledFreeBytes ?? readFreeBytes?.())
          }
          if (lock) {
            try {
              writeFileSync(
                recordFile,
                JSON.stringify({
                  id: token,
                  label,
                  worktree,
                  reserveMiB: decision.reserveMiB,
                  rampMs: decision.rampMs,
                  startedAt: currentTime
                })
              )
            } catch (error) {
              lock.release()
              safeUnlink(recordFile)
              safeUnlink(lockFile)
              return skipUnwritable(error, sampledFreeBytes ?? readFreeBytes?.())
            }
            if (fallbackReason) {
              log(fallbackReason)
            }
            let released = false
            return {
              token,
              inherited: false,
              skipped: false,
              reserveMiB: decision.reserveMiB,
              meta: decision.meta,
              env: { [HEAVY_SLOT_ENV]: token },
              release() {
                if (released) {
                  return
                }
                released = true
                try {
                  lock.release()
                } finally {
                  safeUnlink(recordFile)
                  safeUnlink(lockFile)
                }
              }
            }
          }
        } else {
          waitStatus = {
            label,
            needMiB: decision.needMiB,
            freeMiB,
            pendingMiB,
            reserveFloorMiB,
            activeSlots
          }
        }
      } finally {
        coordinator.release()
      }
    }

    const currentTime = now()
    if (waitStatus && (lastLogAt === null || currentTime - lastLogAt >= logIntervalMs)) {
      log(formatWaitMessage(waitStatus))
      lastLogAt = currentTime
    }
    if (timeoutMs > 0 && currentTime - waitStartedAt >= timeoutMs) {
      throw new Error(
        `Timed out waiting for free memory to run "${label}" after ${Math.round(timeoutMs / 60_000)} min. Close other programs or wait for other checks, or pass --maxWorkers=<n> for tests.`
      )
    }
    await delay(pollIntervalMs, undefined, signal ? { signal } : undefined)
  }
}

export async function withHeavyCommandSlot(options, run) {
  const slot = await acquireHeavyCommandSlot(options)
  try {
    return await run(slot)
  } finally {
    slot.release()
  }
}
