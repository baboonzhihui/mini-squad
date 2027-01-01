import { botGroupTurnOperation } from '../../shared/bots/bot-group-journal'
import { readAgentJournalTurn } from '../../shared/agent-session/lifecycle/records/agent-session-turn-record'
import { isLiveChildWork } from '../../shared/agent-status/child-work/agent-status-child-work-liveness'
import type { BotGroupMessage, BotGroupTurn } from '../../shared/bots/bot-group'
import { runKeyedSerializedOperation } from '../../shared/concurrency/keyed-serialized-operations'
import {
  runsOrcaOrchestrationWait,
  runsOrcaOrchestrationWorkerStart
} from '../../shared/cli/orca-cli-invocations'
import { getStructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { isHostShuttingDown } from '../startup/quit/host-shutdown-state'
import type { OrchestrationDb } from '../runtime/orchestration/db/orchestration-db'
import {
  BotGroupBackgroundCheckStore,
  type BotGroupBackgroundCheck
} from '../runtime/orchestration/db/bot-groups/bot-group-background-checks-db'
import { botGroupRoomTakesOver } from './bot-group-follow-up-delivery'
import { botGroupCanBackgroundCheck } from './bot-background-completion-wakeup'
import { deliverWoken, reserveHandoffTurns } from './bot-group-handoff-wake'
import { isBotGroupArchived } from './bot-group-cleanup-state'
import { isGroupTurnStopped } from './bot-group-stopped-turn'
import type { BotGroupRuntime } from './bot-group-runtime'

const WAKE_GRACE_MS = 20_000
const CHECK_INTERVAL_MS = 5_000
const ACTIVE_LIMIT_MS = 30 * 60_000

type SessionHost = NonNullable<ReturnType<typeof getStructuredAgentSessionHost>>

function liveCommands(host: SessionHost, sessionId: string): Set<string> {
  const records = host.reads.readChildWorkRecords(sessionId) ?? []
  return new Set(
    records.flatMap((record) => {
      const command = record.operation?.input ?? record.description
      return record.kind === 'command' &&
        record.residency === 'background' &&
        record.membership === 'live' &&
        record.parentChildWorkId === undefined &&
        isLiveChildWork(record) &&
        !runsOrcaOrchestrationWait(command) &&
        !runsOrcaOrchestrationWorkerStart(command)
        ? [record.childWorkId]
        : []
    })
  )
}

export class BotGroupBackgroundChecks {
  private readonly store: BotGroupBackgroundCheckStore
  private timer: ReturnType<typeof setTimeout> | undefined
  private closed = false
  private checking = false

  constructor(
    private readonly groups: BotGroupRuntime,
    db: OrchestrationDb
  ) {
    this.store = new BotGroupBackgroundCheckStore(db.db)
    db.onClose(() => {
      this.closed = true
      clearTimeout(this.timer)
    })
  }

  private current(): boolean {
    return !this.closed && !isHostShuttingDown()
  }

  activeGroups(now: number): string[] {
    return this.current()
      ? this.store
          .list()
          .filter((check) => now - check.startedAt < ACTIVE_LIMIT_MS)
          .map(({ groupId }) => groupId)
      : []
  }

  hasGroup(groupId: string): boolean {
    return this.current() && this.store.list().some((check) => check.groupId === groupId)
  }

  cancel(matches: (source: BotGroupMessage, turn: BotGroupTurn) => boolean): void {
    for (const check of this.store.list()) {
      const source = this.source(check)
      if (!source || matches(source.message, source.turn)) {
        this.store.remove(check.sessionId)
      }
    }
  }

  schedule(): void {
    if (this.current() && !this.timer && !this.checking && this.store.list().length > 0) {
      this.timer = setTimeout(() => {
        this.timer = undefined
        void this.reconcile()
      }, CHECK_INTERVAL_MS).unref()
    }
  }

  async ended(sessionId: string, turnId: string): Promise<void> {
    const host = getStructuredAgentSessionHost()
    const owner = this.groups.store.memberOf(sessionId)
    if (!host || !owner || !this.current()) {
      return
    }
    const existing = this.store.list().find((check) => check.sessionId === sessionId)
    const tasks = liveCommands(host, sessionId)
    if (!existing && tasks.size === 0) {
      return
    }
    const { snapshot } = await (
      await host.journalReads(sessionId)
    ).operationWindow({
      turnIds: [turnId],
      withoutToolOutput: true
    })
    const row = snapshot.items.find(({ body }) => body.kind === 'turn' && body.turnId === turnId)
    if (!row || !this.current()) {
      return
    }
    await runKeyedSerializedOperation(this.groups.queues, owner.group.id, async () => {
      if (!this.current()) {
        return
      }
      const current = this.store.list().find((check) => check.sessionId === sessionId)
      if (current && readAgentJournalTurn(row.body)?.originTurnItemId === current.turnItemId) {
        if (current.tasks.every((task) => !tasks.has(task))) {
          this.store.remove(sessionId)
        }
        return
      }
      const operationId = botGroupTurnOperation(
        snapshot,
        row.itemId,
        undefined,
        botGroupRoomTakesOver(this.groups, {
          groupId: owner.group.id,
          threadId: owner.threadId
        })
      )
      if (current || !operationId || tasks.size === 0) {
        return
      }
      const check: BotGroupBackgroundCheck = {
        groupId: owner.group.id,
        sessionId,
        operationId,
        turnItemId: row.itemId,
        tasks: [...tasks],
        startedAt: Date.now()
      }
      const source = this.source(check)
      if (source && botGroupCanBackgroundCheck(source.turn.agent)) {
        this.store.put(check)
        this.schedule()
      }
    })
  }

  private source(
    check: BotGroupBackgroundCheck
  ): { message: BotGroupMessage; turn: BotGroupTurn } | null {
    const message = this.groups.store.operationMessage(check.operationId)
    const turn = message?.turns.find(({ operationId }) => operationId === check.operationId)
    const owner = this.groups.store.memberOf(check.sessionId)
    const bot = turn && this.groups.runtime.bots.list().find(({ id }) => id === turn.botId)
    return message &&
      turn &&
      bot &&
      !bot.paused &&
      owner &&
      !isBotGroupArchived(owner.group) &&
      !isGroupTurnStopped(this.groups, message, turn)
      ? { message, turn }
      : null
  }

  private async reconcile(): Promise<void> {
    if (!this.current()) {
      return
    }
    this.checking = true
    try {
      for (const check of this.store.list()) {
        await runKeyedSerializedOperation(this.groups.queues, check.groupId, () =>
          this.reconcileOne(check)
        )
      }
    } catch (error) {
      console.warn('[bot-groups] could not resume a background check', error)
    } finally {
      this.checking = false
      this.schedule()
    }
  }

  private async reconcileOne(check: BotGroupBackgroundCheck): Promise<void> {
    if (!this.current()) {
      return
    }
    const source = this.source(check)
    if (!source) {
      this.store.remove(check.sessionId)
      return
    }
    const host = getStructuredAgentSessionHost()
    const tasks = host ? liveCommands(host, check.sessionId) : new Set<string>()
    if (check.tasks.some((task) => tasks.has(task))) {
      if (check.readyAt !== undefined) {
        this.store.put({ ...check, readyAt: undefined })
      }
      return
    }
    const work = await host?.currentWork(check.sessionId).catch(() => null)
    if (!this.current() || !this.source(check)) {
      return
    }
    const running = work?.activeTurn()
    if (running && readAgentJournalTurn(running.item.body)?.originTurnItemId === check.turnItemId) {
      this.store.remove(check.sessionId)
      return
    }
    const now = Date.now()
    if (check.readyAt === undefined) {
      this.store.put({ ...check, readyAt: now + WAKE_GRACE_MS })
    } else if (
      now >= check.readyAt &&
      !work?.working() &&
      !running &&
      !work?.hasActionablePrompt()
    ) {
      await this.wake(check, source)
    }
  }

  private async wake(
    check: BotGroupBackgroundCheck,
    source: { message: BotGroupMessage; turn: BotGroupTurn }
  ): Promise<void> {
    const { message, turn } = source
    const id = `background-check:${check.operationId}`
    if (this.groups.store.message(id)) {
      this.store.remove(check.sessionId)
      return
    }
    const { groupId, threadId } = message
    const rootRequestId = message.rootRequestId ?? message.id
    const { turns, contexts } = await reserveHandoffTurns(
      this.groups,
      { groupId, threadId, rootRequestId },
      [turn.botId]
    )
    if (!this.current() || !this.source(check)) {
      return
    }
    this.groups.store.transaction(() => {
      this.groups.store.append(
        {
          id,
          groupId,
          threadId,
          rootRequestId,
          rootSequence: message.rootSequence ?? message.sequence,
          author: { kind: 'bot', id: turn.botId, name: turn.botName },
          text: 'Your background check is no longer running. Read its saved output and exit status and continue the room request. If the result is missing or incomplete, rerun the check.',
          createdAt: Date.now(),
          turns,
          backgroundCheckWake: true
        },
        contexts
      )
      this.store.remove(check.sessionId)
    })
    this.groups.changed(groupId)
    const wake = this.groups.store.message(id)
    if (wake) {
      deliverWoken(this.groups, [wake])
    }
  }
}
