import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { OrchestrationDb } from '../runtime/orchestration/db/orchestration-db'
import { groupHandoffBreaker } from './bot-group-handoff-breaker'
import { handOffGroupMentions, resumeGroupHandoffs } from './bot-group-mention-handoffs'
import { roomChatOf } from './bot-group-room-chat'
import { runtimeBotGroups } from './bot-group-runtime'

const delivered = vi.hoisted(() => [] as string[])
vi.mock('./bot-group-delivery', () => ({
  deliverTurn: async (_groups: unknown, _line: unknown, turn: { botName: string }) => {
    delivered.push(turn.botName)
  }
}))
vi.mock('./bot-group-completed-replies', () => ({ completedGroupReplies: async () => new Map() }))

let directory: string
let db: OrchestrationDb

beforeEach(() => {
  delivered.length = 0
  directory = mkdtempSync(join(tmpdir(), 'orca-handoff-resume-'))
  db = new OrchestrationDb(join(directory, 'orchestration.db'))
})
afterEach(() => {
  db.close()
  rmSync(directory, { recursive: true, force: true })
})

/** A room of Scout and Writer. */
function room() {
  const bots = ['Scout', 'Writer'].map((name, index) => ({
    id: `bot-${index}`,
    name,
    avatar: null,
    agent: 'claude'
  }))
  const ports = {
    getOrchestrationDb: () => db,
    bots: { assertEnabled: () => {}, list: () => bots },
    notifyBotGroupsChanged: () => {}
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: rooms only use the runtime ports below.
  const runtime = ports as unknown as OrcaRuntimeService
  const groups = runtimeBotGroups(runtime)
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
  return { groups, runtime }
}

it('wakes the member the hand-off cap held back, once, when the person resumes', async () => {
  const { groups } = room()
  const turn = {
    operationId: 'op-1',
    botId: 'bot-0',
    botName: 'Scout',
    avatar: null,
    agent: 'claude' as const,
    sessionId: 'bot-group-member-bot-0',
    reply: 'Checked. @Writer please draft it'
  }
  const post = groups.store.append({
    id: 'post-1',
    groupId: 'room-1',
    author: { kind: 'owner' },
    text: 'Ship it',
    createdAt: 0,
    turns: [turn]
  })
  while (groupHandoffBreaker.recordAndCheck('room-1', 'post-1', 'bot-0', 'bot-1').allowed) {
    // Spend the allowance.
  }
  await handOffGroupMentions(groups, post, turn, { full: turn.reply, saved: turn.reply })
  expect(delivered).toEqual([])
  const paused = groups.store.message('handoff-paused:op-1')
  expect(paused?.pausedHandoff).toEqual({ operationId: 'op-1', botIds: ['bot-1'] })

  const resume = () => resumeGroupHandoffs(groups, 'room-1', 'post-1', 'handoff-paused:op-1')
  expect(await resume()).toEqual(['Writer'])
  expect(delivered).toEqual(['Writer'])
  expect(groupHandoffBreaker.getGroupStatus('room-1')).toMatchObject({
    hopCount: 1,
    tripped: false
  })
  expect(await resume()).toEqual([])
  expect(delivered).toEqual(['Writer'])
})

it('keeps an item handed to a fellow member in the room they share', () => {
  const { runtime } = room()
  expect(roomChatOf(runtime, 'bot-group-member-bot-0', 'bot-1')).toBe('bot-group-member-bot-1')
  expect(roomChatOf(runtime, 'bot-group-member-bot-0', 'bot-9')).toBeUndefined()
  expect(roomChatOf(runtime, 'home-chat', 'bot-1')).toBeUndefined()
})
