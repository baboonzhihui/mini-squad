import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, vi } from 'vitest'
import { installFakeAppEnvironment } from '../../../config/scripts/test-runtime/environment/vitest-host-ports-setup'
import { OrchestrationDb } from '../runtime/orchestration/db/orchestration-db'
import { BotGroupBackgroundCheckStore } from '../runtime/orchestration/db/bot-groups/bot-group-background-checks-db'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { BotGroupRuntime } from './bot-group-runtime'
import { endMemoryQueuedTurns } from './bot-group-memory-stop'

const provider = vi.hoisted(() => ({
  running: false,
  currentWork: async () =>
    provider.running
      ? {
          activeTurn: () => ({
            item: {
              body: {
                kind: 'turn',
                turnId: 'reactive',
                state: 'running',
                originTurnItemId: 'launch'
              }
            }
          })
        }
      : null
}))

vi.mock(
  '../native-chat/agent-session-wire/host/structured-agent-session-registry',
  async (load) => ({
    ...(await load<Record<string, unknown>>()),
    getStructuredAgentSessionHost: () => ({
      currentWork: provider.currentWork,
      reads: { readChildWorkRecords: () => [] }
    })
  })
)

vi.mock('./bot-group-handoff-wake', async (load) => ({
  ...(await load<Record<string, unknown>>()),
  reserveHandoffTurns: async () => ({ turns: [], contexts: new Map() }),
  deliverWoken: () => undefined
}))

it.each(['restart', 'native wake', 'stop'] as const)(
  'settles a durable check after %s',
  async (mode) => {
    vi.useFakeTimers()
    provider.running = mode === 'native wake'
    const directory = mkdtempSync(join(tmpdir(), 'orca-group-background-'))
    installFakeAppEnvironment({ getPath: () => directory })
    let db = new OrchestrationDb(join(directory, 'orchestration.db'))
    const ports = {
      getOrchestrationDb: () => db,
      bots: { list: () => [{ id: 'bot' }] },
      notifyBotGroupsChanged() {}
    }
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the test uses group persistence and the ports above.
    const runtime = ports as unknown as OrcaRuntimeService
    try {
      let groups = new BotGroupRuntime(runtime)
      groups.store.put({
        id: 'room',
        name: 'room',
        revision: 1,
        hostId: 'local',
        folder: directory,
        folderWorkspaceId: 'room',
        createdAt: 1,
        members: [{ botId: 'bot', sessionId: 'bot-group-member-check' }],
        replyMode: { kind: 'mentions' }
      })
      groups.store.append({
        id: 'post',
        groupId: 'room',
        author: { kind: 'owner' },
        text: 'Check the branch',
        createdAt: 1,
        turns: [
          {
            operationId: 'check',
            sessionId: 'bot-group-member-check',
            botId: 'bot',
            botName: 'Scout',
            agent: 'claude',
            avatar: null
          }
        ]
      })
      new BotGroupBackgroundCheckStore(db.db).put({
        groupId: 'room',
        sessionId: 'bot-group-member-check',
        operationId: 'check',
        turnItemId: 'launch',
        tasks: ['command'],
        startedAt: Date.now()
      })
      groups.backgroundChecks.schedule()
      if (mode === 'restart') {
        db.close()
        db = new OrchestrationDb(join(directory, 'orchestration.db'))
        groups = new BotGroupRuntime(runtime)
        groups.backgroundChecks.schedule()
      } else if (mode === 'stop') {
        endMemoryQueuedTurns(groups, 'groupTurnInactive', (message) => message.id === 'post')
      }
      await vi.advanceTimersByTimeAsync(65_000)
      const wakes = groups.store
        .roomMessages('room', undefined)
        .filter((message) => message.backgroundCheckWake)
      expect(wakes.map(({ id }) => id)).toEqual(
        mode === 'restart' ? ['background-check:check'] : []
      )
      expect(new BotGroupBackgroundCheckStore(db.db).list()).toEqual([])
    } finally {
      db.close()
      rmSync(directory, { recursive: true, force: true })
      vi.useRealTimers()
    }
  }
)
