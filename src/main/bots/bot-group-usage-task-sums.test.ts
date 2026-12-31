import { expect, it } from 'vitest'
import type { BotGroupMessage } from '../../shared/bots/bot-group'
import { memberUsage, type MemberCall, type MemberCalls } from './bot-group-usage-member-sums'
import { unsortedUsage, usageTasks } from './bot-group-usage-task-sums'

const call = (taskId: string | null, fresh: number, read: number, more = {}): MemberCall => ({
  agent: 'antigravity',
  chatIds: ['chat'],
  at: 50,
  threadAt: 0,
  model: 'pro',
  freshInputTokens: fresh,
  cacheReadTokens: read,
  cacheWriteTokens: null,
  outputTokens: 3,
  taskId,
  ...more
})
const member = (botId: string, calls: MemberCall[], more: Partial<MemberCalls> = {}) => ({
  botId,
  name: botId,
  former: false,
  chatIds: ['chat'],
  sources: [],
  lost: [],
  lostChatIds: [],
  calls,
  gaps: [],
  read: true,
  unreadChats: new Set<string>(),
  spans: [],
  ...more
})
const post = (id: string, createdAt: number): BotGroupMessage => ({
  id,
  groupId: 'group',
  sequence: createdAt,
  author: { kind: 'owner' },
  text: `do\n ${id}`,
  createdAt,
  turns: []
})

it('splits a group into tasks and the rest without losing or repeating a call', () => {
  const miss = { reason: 'unknown' as const, gapMs: 7, previousModel: 'pro' }
  const span = { chatId: 'gone', from: 20, to: 60, taskId: 'b' }
  const members = [
    member('dev', [
      call('a', 100, 0, { first: true }),
      call('a', 10, 200),
      call('b', 30_000, 0, { miss }),
      call(null, 7, 1)
    ]),
    member('test', [call('b', 5, 40)]),
    // Worked on b, but its engine left no record.
    member('lost', [], { read: false, unreadChats: new Set(['gone']), spans: [span] })
  ]
  const posts = new Map([post('a', 10), post('b', 5)].map((message) => [message.id, message]))
  const [a, b, ...others] = usageTasks(
    { store: { message: (id) => posts.get(id) ?? null } },
    members,
    { since: 8, until: 100 },
    undefined
  )
  expect(others).toEqual([])
  expect(a).toMatchObject({
    id: 'a',
    text: 'do a',
    tokens: { calls: 2, uncachedInputTokens: 110, cacheReadTokens: 200, outputTokens: 6 },
    misses: { calls: 0 }
  })
  expect(a?.partial).toBeUndefined()
  expect(b).toMatchObject({
    id: 'b',
    partial: true,
    durationMs: 40,
    tokens: { calls: 2, uncachedInputTokens: 30_005, cacheReadTokens: 40, outputTokens: 6 },
    misses: { calls: 1, uncachedInputTokens: 30_000 }
  })
  expect(b?.members.map(({ botId, tokens }) => [botId, tokens?.calls ?? null])).toEqual([
    ['dev', 1],
    ['test', 1],
    ['lost', null]
  ])
  expect(unsortedUsage(members)?.tokens).toMatchObject({ calls: 1, uncachedInputTokens: 7 })
  const total = members.map((entry) => memberUsage(entry).tokens?.uncachedInputTokens ?? 0)
  expect(total).toEqual([30_117, 5, 0])
  expect(110 + 30_005 + 7).toBe(30_117 + 5)
})
