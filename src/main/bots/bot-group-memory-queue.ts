import { nextGroupWithMemory } from './bot-group-memory-policy'
import type { BotGroupMessage, BotGroupTurn } from '../../shared/bots/bot-group'
import type { BotRunFields } from './bot-run-message-body'
import type { BotGroupRuntime } from './bot-group-runtime'

const RECHECK_MS = 10_000
const IDLE_GRACE_MS = 20_000

type WaitingTurn = {
  operationId: string
  groupId: string
  sequence: number
  createdAt?: number
  source?: 'mail'
  valid?: () => boolean
  passWhenActive?: boolean
}

export class BotGroupMemoryQueue {
  readonly deliveries = new Map<string, Promise<string | undefined>>()
  private readonly waiting = new Map<
    string,
    WaitingTurn & { ready: Promise<boolean>; release: (admitted: boolean) => void }
  >()
  private readonly admittedAt = new Map<string, number>()
  private readonly lastActiveAt = new Map<string, number>()
  private timer: ReturnType<typeof setTimeout> | undefined
  private checking = false
  private requested = false

  constructor(
    private readonly deps: {
      active: () => Promise<ReadonlySet<string>>
      availableMemory: () => Promise<number>
      reserveGb: () => number
      changed: (groupId: string) => void
      current: () => boolean
      pending: (operationId: string) => boolean
    }
  ) {}

  wait(turn: WaitingTurn): Promise<boolean> {
    const existing = this.waiting.get(turn.operationId)
    if (existing) {
      return existing.ready
    }
    const { promise, resolve } = Promise.withResolvers<boolean>()
    this.waiting.set(turn.operationId, { ...turn, ready: promise, release: resolve })
    this.deps.changed(turn.groupId)
    this.recheck()
    return promise
  }

  has(operationId: string): boolean {
    return this.waiting.has(operationId)
  }

  hasAdmission(groupId: string): boolean {
    return this.admittedAt.has(groupId)
  }

  hasGroup(groupId: string): boolean {
    return [...this.waiting.values()].some((turn) => turn.groupId === groupId)
  }

  prune(): void {
    for (const turn of this.waiting.values()) {
      if (
        !this.deps.current() ||
        !(turn.valid ? turn.valid() : this.deps.pending(turn.operationId))
      ) {
        this.waiting.delete(turn.operationId)
        turn.release(false)
      }
    }
    if (this.waiting.size === 0) {
      clearTimeout(this.timer)
    }
  }

  touch(groupId: string): void {
    if (this.admittedAt.has(groupId)) {
      this.lastActiveAt.set(groupId, Date.now())
    }
    this.recheck()
  }

  recheck(): void {
    if (this.waiting.size === 0) {
      return
    }
    this.requested = true
    if (!this.checking) {
      this.checking = true
      clearTimeout(this.timer)
      queueMicrotask(() => void this.check())
    }
  }

  private async check(): Promise<void> {
    try {
      this.prune()
      while (this.requested && this.waiting.size > 0) {
        this.requested = false
        const [active, availableMemory] = await Promise.all([
          this.deps.active(),
          this.deps.availableMemory().catch(() => 0)
        ])
        const now = Date.now()
        this.prune()
        for (const [groupId, at] of this.lastActiveAt) {
          if (active.has(groupId)) {
            this.lastActiveAt.set(groupId, now)
          } else if (now - at >= IDLE_GRACE_MS) {
            this.lastActiveAt.delete(groupId)
            this.admittedAt.delete(groupId)
          }
        }
        for (const turn of this.waiting.values()) {
          if (turn.passWhenActive && active.has(turn.groupId)) {
            this.waiting.delete(turn.operationId)
            turn.release(true)
            this.deps.changed(turn.groupId)
          }
        }
        for (;;) {
          const next = nextGroupWithMemory({
            waiting: [...this.waiting.values()],
            active,
            admittedAt: this.admittedAt,
            availableMemory,
            reserveGb: this.deps.reserveGb(),
            now
          })
          if (!next) {
            break
          }
          if (!this.admittedAt.has(next)) {
            this.admittedAt.set(next, now)
          }
          this.lastActiveAt.set(next, now)
          for (const turn of this.waiting.values()) {
            if (turn.groupId === next) {
              this.waiting.delete(turn.operationId)
              turn.release(true)
            }
          }
          this.deps.changed(next)
        }
      }
    } catch (error) {
      console.warn('[bot-groups] memory admission was cut short', error)
    } finally {
      this.checking = false
      if (this.waiting.size > 0) {
        this.timer = setTimeout(() => this.recheck(), RECHECK_MS).unref()
      }
    }
  }
}

type AdmittedTurn = (
  groups: BotGroupRuntime,
  message: BotGroupMessage,
  turn: BotGroupTurn,
  run?: BotRunFields
) => Promise<string | undefined>

export function withGroupMemoryAdmission(deliver: AdmittedTurn): AdmittedTurn {
  return async (groups, message, turn, run) => {
    if (
      message.backgroundCheckWake ||
      (message.author.kind === 'owner' && !message.automationRun && !run)
    ) {
      return deliver(groups, message, turn, run)
    }
    const { memoryQueue } = groups
    const previous = memoryQueue.deliveries.get(turn.operationId)
    if (previous) {
      return previous
    }
    if (groups.store.pendingContext(turn.operationId) === null) {
      return undefined
    }
    const waitEnded = run?.waitingForMemory?.(turn.sessionId)
    const delivery = memoryQueue
      .wait({
        operationId: turn.operationId,
        groupId: message.groupId,
        sequence: message.sequence,
        createdAt: message.createdAt
      })
      .then((admitted) => {
        waitEnded?.()
        return admitted ? deliver(groups, message, turn, run) : undefined
      })
      .finally(() => memoryQueue.deliveries.delete(turn.operationId))
    memoryQueue.deliveries.set(turn.operationId, delivery)
    return delivery
  }
}
