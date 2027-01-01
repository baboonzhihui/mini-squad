import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { installFakeAppEnvironment } from '../../../config/scripts/test-runtime/environment/vitest-host-ports-setup'
import { OrchestrationDb } from '../runtime/orchestration/db/orchestration-db'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { BotGroupRuntime } from './bot-group-runtime'
import { withGroupMemoryAdmission } from './bot-group-memory-queue'
import { endMemoryQueuedTurns } from './bot-group-memory-stop'

vi.mock('../memory/host-memory', () => ({
  collectHostMemory: async () => ({ availableMemory: 0 })
}))

it('keeps pending handoffs across restart, skips stopped turns and delivers each operation once', async () => {
  const directory = mkdtempSync(join(tmpdir(), 'orca-group-memory-'))
  installFakeAppEnvironment({ getPath: () => directory })
  const path = join(directory, 'orchestration.db')
  let db = new OrchestrationDb(path)
  const ports = { getOrchestrationDb: () => db, notifyBotGroupsChanged() {} }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: only the group store and its change notification are needed.
  const runtime = ports as unknown as OrcaRuntimeService
  const delivered: string[] = []
  const deliver = withGroupMemoryAdmission(async (groups, _message, turn) => {
    delivered.push(turn.operationId)
    groups.store.delivered([turn.operationId])
    return turn.operationId
  })
  try {
    let groups = new BotGroupRuntime(runtime)
    const append = (id: string, author: 'owner' | 'bot' = 'bot') => {
      groups.store.put({
        id,
        name: id,
        revision: 1,
        hostId: 'local',
        folder: directory,
        folderWorkspaceId: id,
        createdAt: 1,
        members: [{ botId: id, sessionId: `bot-group-member-${id}` }],
        replyMode: { kind: 'mentions' }
      })
      const message = groups.store.append(
        {
          id,
          groupId: id,
          text: id,
          author: author === 'owner' ? { kind: 'owner' } : { kind: 'bot', id, name: id },
          createdAt: 1,
          turns: [
            {
              operationId: id,
              sessionId: `bot-group-member-${id}`,
              botId: id,
              botName: id,
              agent: 'claude',
              avatar: null
            }
          ]
        },
        new Map([[id, '[]']])
      )
      return { message, turn: message.turns[0]! }
    }
    const running = append('running')
    const stopped = append('stopped')
    const paused = append('paused')
    const next = append('next')
    const later = append('later')
    const owner = append('direct', 'owner')
    await deliver(groups, running.message, running.turn)
    const canceled = deliver(groups, stopped.message, stopped.turn)
    const pausedDelivery = deliver(groups, paused.message, paused.turn)
    const queued = deliver(groups, next.message, next.turn)
    const queuedAgain = deliver(groups, next.message, next.turn)
    const queuedLater = deliver(groups, later.message, later.turn)
    await deliver(groups, owner.message, owner.turn)
    endMemoryQueuedTurns(groups, 'groupTurnInactive', (message) => message.id === 'stopped')
    endMemoryQueuedTurns(groups, 'groupBotPausedNotStarted', (message) => message.id === 'paused')
    await expect(canceled).resolves.toBeUndefined()
    await expect(pausedDelivery).resolves.toBeUndefined()
    expect(groups.store.message('stopped')?.turns[0]?.outcome).toBe('cancellation')
    expect(groups.store.message('paused')?.turns[0]?.failure?.code).toBe('groupBotPausedNotStarted')
    expect(delivered).toEqual(['running', 'direct'])
    db.close()
    await expect(Promise.all([queued, queuedAgain, queuedLater])).resolves.toEqual([
      undefined,
      undefined,
      undefined
    ])

    db = new OrchestrationDb(path)
    groups = new BotGroupRuntime(runtime)
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    const pending = groups.store.pending().toReversed()
    expect(pending.map(({ message }) => message.id).sort()).toEqual(['later', 'next'])
    for (const { message, turn } of pending) {
      void deliver(groups, message, turn)
      void deliver(groups, message, turn)
    }
    await vi.advanceTimersByTimeAsync(1)
    expect(delivered).toEqual(['running', 'direct', 'next'])
    expect(groups.store.pending().map(({ message }) => message.id)).toEqual(['later'])
    await vi.advanceTimersByTimeAsync(30_000)
    expect(delivered).toEqual(['running', 'direct', 'next', 'later'])
    expect(groups.store.pending()).toEqual([])
  } finally {
    db.close()
    vi.useRealTimers()
    rmSync(directory, { recursive: true, force: true })
  }
})
