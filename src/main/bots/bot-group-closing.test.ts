import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, onTestFinished, vi } from 'vitest'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { OrchestrationDb } from '../runtime/orchestration/db/orchestration-db'
import { askForClosing } from './bot-group-closing'
import { runtimeBotGroups } from './bot-group-runtime'

const delivered = vi.hoisted((): string[] => [])
vi.mock('./bot-group-delivery', () => ({
  deliverTurn: async (_groups: unknown, _line: unknown, turn: { botName: string }) => {
    delivered.push(turn.botName)
  }
}))
vi.mock('./bot-group-completed-replies', () => ({ completedGroupReplies: async () => new Map() }))
vi.mock('node:timers/promises', () => ({ setTimeout: async () => {} }))

/** A request posted at 100 whose tester's turn is over, with one to-do closed at 200. */
function room() {
  delivered.length = 0
  const directory = mkdtempSync(join(tmpdir(), 'orca-room-closing-'))
  const db = new OrchestrationDb(join(directory, 'orchestration.db'))
  onTestFinished(() => {
    db.close()
    rmSync(directory, { recursive: true, force: true })
  })
  const bots = ['测试', '技术经理'].map((name, index) => ({
    id: `bot-${index}`,
    name,
    folder: `bot-${index}`,
    avatar: null,
    agent: 'claude' as const
  }))
  const items = { open: 0, closedAt: 200 }
  const list = async ({ botId, statuses }: { botId: string; statuses: string[] }) => ({
    items:
      botId !== 'bot-0'
        ? []
        : statuses.includes('done')
          ? [{ closedAt: items.closedAt }]
          : Array.from({ length: items.open }, () => ({}))
  })
  const ports = {
    getOrchestrationDb: () => db,
    bots: { enabled: () => true, list: () => bots, systemBot: () => null },
    botItems: { store: () => ({ list }) },
    notifyBotGroupsChanged: () => {},
    ensureStructuredAgentSessionHost: async () => null
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: rooms only use the runtime ports above.
  const groups = runtimeBotGroups(ports as unknown as OrcaRuntimeService)
  groups.store.put({
    id: 'room-1',
    name: 'Release',
    hostId: 'local',
    revision: 1,
    folder: '/work/release',
    folderWorkspaceId: 'folder:release',
    createdAt: 0,
    members: bots.map(({ id }) => ({ botId: id, sessionId: `bot-group-member-${id}` })),
    replyMode: { kind: 'mentions' }
  })
  const post = (reply: string | null | undefined) =>
    groups.store.append({
      id: 'post-1',
      groupId: 'room-1',
      author: { kind: 'owner' },
      text: 'Ship it',
      createdAt: 100,
      turns: [
        {
          operationId: 'op-1',
          botId: 'bot-0',
          botName: '测试',
          avatar: null,
          agent: 'claude',
          sessionId: 'bot-group-member-bot-0',
          ...(reply === undefined ? {} : { reply })
        }
      ]
    })
  return { groups, items, post }
}

it('asks the lead how it ended, once, when the last to-do closed in silence', async () => {
  const { groups, post } = room()
  post(null)
  await askForClosing(groups, 'room-1')
  await askForClosing(groups, 'room-1')
  expect(delivered).toEqual(['技术经理'])
  expect(groups.store.messages('room-1').at(-1)).toMatchObject({
    closing: true,
    rootRequestId: 'post-1'
  })
})

it('asks nobody while work goes on, or once the owner was told', async () => {
  const running = room()
  running.post(undefined)
  await askForClosing(running.groups, 'room-1')

  const open = room()
  open.post(null)
  open.items.open = 1
  await askForClosing(open.groups, 'room-1')

  const before = room()
  before.post(null)
  before.items.closedAt = 50
  await askForClosing(before.groups, 'room-1')

  const told = room()
  const { sequence } = told.post('Done: open index.html')
  told.groups.store.setLatest(
    'room-1',
    { authorName: '测试', text: 'Done: open index.html', at: 300 },
    { post: sequence }
  )
  await askForClosing(told.groups, 'room-1')
  expect(delivered).toEqual([])
})
