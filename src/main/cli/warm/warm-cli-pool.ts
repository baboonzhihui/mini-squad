// Keeps CLI processes loaded while agents are using the CLI, so a command skips the second or so
// it takes to load. Each serves one command; the launcher starts its own CLI when none is ready.
import { randomBytes } from 'node:crypto'
import type { EventEmitter } from 'node:events'
import { mkdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { forkProcess } from '@orca/process-host/fork-process'
import {
  WARM_CLI_LOADING_SUFFIX,
  WARM_CLI_READY_SUFFIX,
  warmCliDirectory
} from '../../../shared/cli/warm-cli-protocol'
import { setWarmCliActivityListener } from './warm-cli-activity'

/** Enough for commands chained in one shell line: each takes a third of a worker's start. */
const POOL_SIZE = 4
const IDLE_STOP_MS = 5 * 60_000
const MAX_FAILED_STARTS = 3

type WarmCliWorker = EventEmitter & { connected: boolean; disconnect: () => void }

export type WarmCliPoolOptions = {
  userDataPath: string
  startWorker: (basePath: string) => WarmCliWorker
  size?: number
  idleStopMs?: number
}

export class WarmCliPool {
  private readonly directory: string
  private readonly size: number
  private readonly idleStopMs: number
  /** The launcher waits for a worker only while the directory exists; changes to it run in turn. */
  private directoryChange: Promise<void>
  /** Workers that have not taken a command, by their files' path; null until forked. */
  private readonly waiting = new Map<string, WarmCliWorker | null>()
  private idleTimer: NodeJS.Timeout | null = null
  private failedStarts = 0

  constructor(private readonly options: WarmCliPoolOptions) {
    this.directory = warmCliDirectory(options.userDataPath)
    this.size = options.size ?? POOL_SIZE
    this.idleStopMs = options.idleStopMs ?? IDLE_STOP_MS
    // Files a crash left behind name processes that are gone.
    this.directoryChange = this.removeDirectory()
  }

  noteActivity(): void {
    if (this.idleTimer) {
      clearTimeout(this.idleTimer)
    } else {
      this.failedStarts = 0
      this.directoryChange = this.directoryChange.then(async () => {
        await mkdir(this.directory, { recursive: true, mode: 0o700 })
      })
      // Each start reports it.
      this.directoryChange.catch(() => {})
    }
    this.idleTimer = setTimeout(() => this.stop(), this.idleStopMs)
    this.idleTimer.unref()
    this.fill()
  }

  stop(): void {
    if (!this.idleTimer) {
      return
    }
    clearTimeout(this.idleTimer)
    this.idleTimer = null
    for (const [basePath, child] of this.waiting) {
      this.release(basePath)
      // A waiting worker exits without its parent; one that just took a command finishes it.
      if (child?.connected) {
        child.disconnect()
      }
    }
    this.directoryChange = this.directoryChange.then(
      () => this.removeDirectory(),
      () => this.removeDirectory()
    )
  }

  private removeDirectory(): Promise<void> {
    return rm(this.directory, { recursive: true, force: true, maxRetries: 5 }).catch((error) =>
      console.warn('[warm-cli] Could not clear the worker directory:', error)
    )
  }

  private fill(): void {
    while (
      this.idleTimer &&
      this.waiting.size < this.size &&
      this.failedStarts < MAX_FAILED_STARTS
    ) {
      const basePath = join(this.directory, randomBytes(8).toString('hex'))
      this.waiting.set(basePath, null)
      void this.start(basePath)
    }
  }

  private async start(basePath: string): Promise<void> {
    try {
      await this.directoryChange
      await writeFile(`${basePath}${WARM_CLI_LOADING_SUFFIX}`, '', { mode: 0o600 })
      if (!this.waiting.has(basePath)) {
        this.release(basePath)
        return
      }
      const child = this.options.startWorker(basePath)
      this.waiting.set(basePath, child)
      child.on('message', (message) => {
        if (message === 'ready') {
          this.failedStarts = 0
        } else if (message === 'claimed') {
          this.waiting.delete(basePath)
          this.fill()
        }
      })
      const onGone = (): void => this.replaceFailed(basePath)
      child.on('error', onGone)
      child.on('exit', onGone)
    } catch (error) {
      console.warn('[warm-cli] Could not start a worker:', error)
      this.replaceFailed(basePath)
    }
  }

  private replaceFailed(basePath: string): void {
    if (this.waiting.has(basePath)) {
      this.failedStarts += 1
      this.release(basePath)
      this.fill()
    }
  }

  private release(basePath: string): void {
    this.waiting.delete(basePath)
    for (const suffix of [WARM_CLI_LOADING_SUFFIX, WARM_CLI_READY_SUFFIX]) {
      rm(`${basePath}${suffix}`, { force: true }).catch(() => {})
    }
  }
}

export function installWarmCliPool(options: { userDataPath: string; resourcesPath: string }): void {
  const modulePath = join(
    options.resourcesPath,
    'app.asar.unpacked',
    'out',
    'cli',
    'warm',
    'warm-cli-bundle.js'
  )
  const pool = new WarmCliPool({
    userDataPath: options.userDataPath,
    startWorker: (basePath) =>
      forkProcess({
        modulePath,
        args: [basePath],
        cwd: options.userDataPath,
        env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
        execArgv: [],
        stdio: ['ignore', 'ignore', 'ignore', 'ipc']
      })
  })
  setWarmCliActivityListener(() => pool.noteActivity())
}
