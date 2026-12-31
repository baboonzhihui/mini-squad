import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, onTestFinished, vi } from 'vitest'
import type { BotGroupTurn } from '../../shared/bots/bot-group'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { OrchestrationDb } from '../runtime/orchestration/db/orchestration-db'
import { runtimeBotGroups } from './bot-group-runtime'
import { askWhatWasOnlyWritten, questionsToOwner } from './bot-group-unasked'

const delivered = vi.hoisted((): string[] => [])
vi.mock('./bot-group-delivery', () => ({
  deliverTurn: async (_groups: unknown, _line: unknown, turn: { botName: string }) => {
    delivered.push(turn.botName)
  }
}))
vi.mock('./bot-group-completed-replies', () => ({ completedGroupReplies: async () => new Map() }))

/** 前端 answers a request posted at 100; `askedAt` is when it last asked its owner on a to-do. */
function room(askedAt?: number) {
  delivered.length = 0
  const directory = mkdtempSync(join(tmpdir(), 'orca-room-unasked-'))
  const db = new OrchestrationDb(join(directory, 'orchestration.db'))
  onTestFinished(() => {
    db.close()
    rmSync(directory, { recursive: true, force: true })
  })
  const bot = { id: 'bot-0', name: '前端', folder: 'bot-0', avatar: null, agent: 'claude' as const }
  const ports = {
    getOrchestrationDb: () => db,
    bots: { enabled: () => true, list: () => [bot], systemBot: () => null },
    botItems: {
      store: () => ({
        list: async () => ({ items: askedAt === undefined ? [] : [{ lastActivityAt: askedAt }] })
      })
    },
    notifyBotGroupsChanged: () => {},
    ensureStructuredAgentSessionHost: async () => null
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: rooms only use the runtime ports above.
  const groups = runtimeBotGroups(ports as unknown as OrcaRuntimeService)
  const sessionId = 'bot-group-member-bot-0'
  groups.store.put({
    id: 'room-1',
    name: 'Release',
    hostId: 'local',
    revision: 1,
    folder: '/work/release',
    folderWorkspaceId: 'folder:release',
    createdAt: 0,
    members: [{ botId: bot.id, sessionId }],
    replyMode: { kind: 'mentions' }
  })
  const turn: BotGroupTurn = {
    operationId: 'op-1',
    botId: bot.id,
    botName: bot.name,
    avatar: null,
    agent: 'claude',
    sessionId
  }
  const post = (id: string) =>
    groups.store.append({
      id,
      groupId: 'room-1',
      author: { kind: 'owner' },
      text: 'Tidy the page',
      createdAt: 100,
      turns: id === 'post-1' ? [turn] : []
    })
  return { groups, post, turn }
}

it('wakes the member once for a question it only wrote', async () => {
  const { groups, post, turn } = room()
  const message = post('post-1')
  await askWhatWasOnlyWritten(groups, message, turn, '改好了。要删掉旧按钮吗？')
  await askWhatWasOnlyWritten(groups, message, turn, '改好了。要删掉旧按钮吗？')
  expect(delivered).toEqual(['前端'])
  const line = groups.store.messages('room-1').at(-1)
  expect(line).toMatchObject({ asking: '要删掉旧按钮吗？', rootRequestId: 'post-1' })
  // Its own answer asks no more, or the two would go on for ever.
  await askWhatWasOnlyWritten(groups, line!, line!.turns[0]!, '还要别的吗？')
  expect(delivered).toEqual(['前端'])
})

it('wakes nobody once it was asked, or once the owner went on', async () => {
  const asked = room(150)
  await askWhatWasOnlyWritten(asked.groups, asked.post('post-1'), asked.turn, '要提交吗？')
  const answered = room()
  const message = answered.post('post-1')
  answered.post('post-2')
  await askWhatWasOnlyWritten(answered.groups, message, answered.turn, '要提交吗？')
  expect(delivered).toEqual([])
})

it('reads only what is asked of the owner', async () => {
  expect(await questionsToOwner('**另外**，要不要一起去掉？我建议去掉。\n\nShip it now?')).toBe(
    '**另外**，要不要一起去掉？\nShip it now?'
  )
  for (const other of [
    '好了，见 https://example.com/?a=1&b=2 和 `要吗？`。',
    '页面上写着“确定删除吗？”，已经改掉。',
    '> 要不要改？\n\n已经改了。',
    '@测试 能再看一遍吗？',
    '```\nready?\n```'
  ]) {
    expect(await questionsToOwner(other)).toBe('')
  }
})
