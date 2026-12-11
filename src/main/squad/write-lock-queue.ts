import { resolve } from 'node:path'

export type WriteLockHolder = {
  botId: string
  taskId: string
  acquiredAt: number
}

export type WriteLockSnapshot = {
  repoPath: string
  activeWriter: WriteLockHolder | null
  queuedWriters: readonly { botId: string; taskId: string; enqueuedAt: number }[]
  activeReaders: number
}

type PendingWriter = {
  botId: string
  taskId: string
  enqueuedAt: number
  grant: () => void
  reject: (error: Error) => void
  timer: ReturnType<typeof setTimeout> | null
}

type RepoLockState = {
  activeWriter: WriteLockHolder | null
  activeReaders: number
  writerQueue: PendingWriter[]
  readerWaiters: Array<() => void>
}

/**
 * 项目目录写锁队列（RWLock + FIFO 写队列）：
 * - 允许多个 Bot 并发只读检查同一个直连项目目录；
 * - 同一时间仅允许一个 Bot 持有该目录写锁，其余写任务按 FIFO 排队；
 * - 支持超时保护与异常自动释放，避免死锁阻塞整支特战队。
 */
export class RepoWriteLockQueue {
  private readonly states = new Map<string, RepoLockState>()

  private stateFor(repoPath: string): RepoLockState {
    const key = resolve(repoPath)
    let state = this.states.get(key)
    if (!state) {
      state = {
        activeWriter: null,
        activeReaders: 0,
        writerQueue: [],
        readerWaiters: []
      }
      this.states.set(key, state)
    }
    return state
  }

  async withReadAccess<T>(repoPath: string, fn: () => Promise<T>): Promise<T> {
    const state = this.stateFor(repoPath)
    if (state.activeWriter !== null || state.writerQueue.length > 0) {
      await new Promise<void>((resolveWait) => {
        state.readerWaiters.push(resolveWait)
      })
    }
    state.activeReaders += 1
    try {
      return await fn()
    } finally {
      state.activeReaders = Math.max(0, state.activeReaders - 1)
      this.pump(repoPath)
    }
  }

  async withWriteLock<T>(
    repoPath: string,
    owner: { botId: string; taskId: string },
    fn: () => Promise<T>,
    options: { timeoutMs?: number } = {}
  ): Promise<T> {
    const release = await this.acquireWriteLock(repoPath, owner, options.timeoutMs)
    try {
      return await fn()
    } finally {
      release()
    }
  }

  acquireWriteLock(
    repoPath: string,
    owner: { botId: string; taskId: string },
    timeoutMs = 120_000
  ): Promise<() => void> {
    const state = this.stateFor(repoPath)
    const canGrantNow =
      state.activeWriter === null && state.activeReaders === 0 && state.writerQueue.length === 0

    if (canGrantNow) {
      state.activeWriter = { ...owner, acquiredAt: Date.now() }
      return Promise.resolve(this.createReleaser(repoPath, state.activeWriter))
    }

    return new Promise<() => void>((resolveGrant, rejectGrant) => {
      const entry: PendingWriter = {
        botId: owner.botId,
        taskId: owner.taskId,
        enqueuedAt: Date.now(),
        grant: () => {
          if (entry.timer) {
            clearTimeout(entry.timer)
            entry.timer = null
          }
          const holder: WriteLockHolder = { ...owner, acquiredAt: Date.now() }
          state.activeWriter = holder
          resolveGrant(this.createReleaser(repoPath, holder))
        },
        reject: rejectGrant,
        timer: null
      }

      if (timeoutMs > 0) {
        entry.timer = setTimeout(() => {
          const idx = state.writerQueue.indexOf(entry)
          if (idx !== -1) {
            state.writerQueue.splice(idx, 1)
          }
          rejectGrant(
            new Error(
              `Write lock timeout (${timeoutMs}ms) for ${resolve(repoPath)} requested by ${owner.botId}/${owner.taskId}`
            )
          )
          this.pump(repoPath)
        }, timeoutMs)
      }

      state.writerQueue.push(entry)
    })
  }

  snapshot(repoPath: string): WriteLockSnapshot {
    const key = resolve(repoPath)
    const state = this.states.get(key)
    if (!state) {
      return {
        repoPath: key,
        activeWriter: null,
        queuedWriters: [],
        activeReaders: 0
      }
    }
    return {
      repoPath: key,
      activeWriter: state.activeWriter ? { ...state.activeWriter } : null,
      queuedWriters: state.writerQueue.map(({ botId, taskId, enqueuedAt }) => ({
        botId,
        taskId,
        enqueuedAt
      })),
      activeReaders: state.activeReaders
    }
  }

  private createReleaser(repoPath: string, holder: WriteLockHolder): () => void {
    let released = false
    return () => {
      if (released) {
        return
      }
      released = true
      const state = this.states.get(resolve(repoPath))
      if (!state || state.activeWriter !== holder) {
        return
      }
      state.activeWriter = null
      this.pump(repoPath)
    }
  }

  private pump(repoPath: string): void {
    const key = resolve(repoPath)
    const state = this.states.get(key)
    if (!state) {
      return
    }
    if (state.activeWriter === null && state.activeReaders === 0 && state.writerQueue.length > 0) {
      const nextWriter = state.writerQueue.shift()!
      nextWriter.grant()
      return
    }
    if (state.activeWriter === null && state.writerQueue.length === 0 && state.readerWaiters.length > 0) {
      const waiters = state.readerWaiters.splice(0, state.readerWaiters.length)
      for (const wake of waiters) {
        wake()
      }
      return
    }
    if (
      state.activeWriter === null &&
      state.activeReaders === 0 &&
      state.writerQueue.length === 0 &&
      state.readerWaiters.length === 0
    ) {
      this.states.delete(key)
    }
  }
}

export const sharedRepoWriteLockQueue = new RepoWriteLockQueue()
