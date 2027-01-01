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
import { CodexBackgroundTaskTracker } from '../codex/structured/background-work/codex-background-task-tracker'
import { journalSubmission } from './bot-journal-submission.test-fixture'
import { botGroupTurnBody } from './bot-group-turn-body'

const commandRecord = (childWorkId: string) => ({
  childWorkId,
  kind: 'command',
  residency: 'background',
  membership: 'live',
  state: 'working'
})

type Provider = {
  running: boolean
  records: ReturnType<typeof commandRecord>[] | undefined
  window: ReturnType<typeof vi.fn>
  currentWork: () => Promise<unknown>
}
const provider = vi.hoisted((): Provider => ({
  running: false,
  records: undefined,
  window: vi.fn(),
  currentWork: async () =>
    provider.running
      ? {
          working: () => true,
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
      journalReads: async () => ({ operationWindow: provider.window }),
      reads: { readChildWorkRecords: () => provider.records, publishStatus: () => undefined }
    })
  })
)

vi.mock('./bot-group-handoff-wake', async (load) => ({
  ...(await load<Record<string, unknown>>()),
  reserveHandoffTurns: async () => ({ turns: [], contexts: new Map() }),
  deliverWoken: () => undefined
}))

it.each(['restart', 'native wake', 'stop', 'codex'] as const)(
  'settles a durable check after %s',
  async (mode) => {
    vi.useFakeTimers()
    provider.running = mode === 'native wake'
    provider.records = mode === 'restart' ? undefined : []
    const directory = mkdtempSync(join(tmpdir(), 'orca-group-background-'))
    installFakeAppEnvironment({ getPath: () => directory })
    let db = new OrchestrationDb(join(directory, 'orchestration.db'))
    const ports = {
      getOrchestrationDb: () => db,
      bots: { list: () => [{ id: 'bot', agent: mode === 'codex' ? 'codex' : 'claude' }] },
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
            agent: mode === 'codex' ? 'codex' : 'claude',
            avatar: null
          }
        ]
      })
      const store = new BotGroupBackgroundCheckStore(db.db)
      const seed = {
        groupId: 'room',
        sessionId: 'bot-group-member-check',
        operationId: 'check',
        turnItemId: 'launch',
        taskId: 'command',
        startedAt: Date.now()
      }
      if (mode !== 'codex') {
        store.put(seed)
      }
      groups.backgroundChecks.schedule()
      if (mode === 'restart') {
        db.close()
        db = new OrchestrationDb(join(directory, 'orchestration.db'))
        groups = new BotGroupRuntime(runtime)
        groups.backgroundChecks.schedule()
        await vi.advanceTimersByTimeAsync(30_000)
        expect(new BotGroupBackgroundCheckStore(db.db).list()).toMatchObject([
          { taskId: 'command' }
        ])
        expect(
          groups.store.roomMessages('room', undefined).filter((row) => row.backgroundCheckWake)
        ).toEqual([])
        provider.records = []
      } else if (mode === 'stop') {
        endMemoryQueuedTurns(groups, 'groupTurnInactive', (message) => message.id === 'post')
      } else if (mode === 'native wake') {
        provider.window.mockResolvedValue({
          snapshot: {
            items: [
              {
                itemId: 'native',
                body: {
                  kind: 'turn',
                  turnId: 'reactive',
                  state: 'completed',
                  originTurnItemId: 'launch'
                }
              }
            ],
            submissions: []
          }
        })
        provider.records = [commandRecord('next-check')]
        await groups.backgroundChecks.ended(seed.sessionId, 'reactive')
        expect(store.list().map(({ taskId }) => taskId)).toEqual(['next-check'])
        provider.records = []
        provider.running = false
      } else {
        const tracker = new CodexBackgroundTaskTracker('thread')
        for (const id of ['check-task', 'dev-server']) {
          tracker.observe({
            threadId: 'thread',
            method: 'item/started',
            params: {
              turnId: 'turn',
              item: {
                id,
                type: 'commandExecution',
                status: 'inProgress',
                source: 'unifiedExecStartup',
                processId: id
              }
            }
          })
        }
        provider.window.mockImplementationOnce(async () => {
          tracker.observe({
            threadId: 'thread',
            method: 'turn/completed',
            params: { turn: { id: 'turn', status: 'completed' } }
          })
          provider.records = tracker
            .drainChildWorkEvidence(Date.now())
            .flatMap((edge) =>
              edge.type === 'live' && edge.child.residency === 'background'
                ? [commandRecord(edge.child.handle.id)]
                : []
            )
          return {
            snapshot: {
              items: [
                {
                  itemId: 'launch',
                  body: { kind: 'turn', turnId: 'turn', state: 'completed', userItemId: 'prompt' }
                },
                { itemId: 'prompt', body: { kind: 'message', role: 'user', blocks: [] } }
              ],
              submissions: [
                journalSubmission({ clientMessageId: 'check', providerItemId: 'prompt' })
              ]
            }
          }
        })
        await groups.backgroundChecks.ended(seed.sessionId, 'turn')
        expect(store.list().map(({ taskId }) => taskId)).toEqual([
          'codex-command:primary:check-task',
          'codex-command:primary:dev-server'
        ])
        provider.records = [commandRecord('codex-command:primary:dev-server')]
      }
      await vi.advanceTimersByTimeAsync(65_000)
      const wakes = groups.store
        .roomMessages('room', undefined)
        .filter((message) => message.backgroundCheckWake)
      expect(wakes.map(({ id }) => id)).toEqual(
        mode === 'restart'
          ? ['background-check:check:command']
          : mode === 'native wake'
            ? ['background-check:check:next-check']
            : mode === 'codex'
              ? ['background-check:check:codex-command%3Aprimary%3Acheck-task']
              : []
      )
      if (mode === 'restart') {
        const body = botGroupTurnBody({
          botName: 'Scout',
          roomName: 'Test Room',
          members: [],
          context: '[]',
          message: wakes[0]!,
          original: groups.store.message('post')!
        })
        expect(body.memorySource).toBe('Squad check notice in Test Room')
        expect(body.blocks).toContainEqual(
          expect.objectContaining({
            text: expect.stringMatching(
              /Squad check notice \(room message [\s\S]+Original human instruction \(room message post\):\nCheck the branch/
            )
          })
        )
      }
      expect(new BotGroupBackgroundCheckStore(db.db).list().map(({ taskId }) => taskId)).toEqual(
        mode === 'codex' ? ['codex-command:primary:dev-server'] : []
      )
    } finally {
      db.close()
      rmSync(directory, { recursive: true, force: true })
      vi.useRealTimers()
    }
  }
)
