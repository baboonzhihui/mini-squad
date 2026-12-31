import { describe, expect, it, vi } from 'vitest'
import type { BotGroup } from '../../../shared/bots/bot-group'
import {
  publishBotGroups,
  readBotGroups,
  subscribeToBotGroupChanges
} from './bot-group-catalog-snapshot'

function makeGroup(overrides: Partial<BotGroup> = {}): BotGroup {
  return {
    id: 'group-1',
    name: 'Test group',
    hostId: 'local',
    revision: 1,
    folder: 'group-1',
    folderWorkspaceId: 'home-1',
    createdAt: 1000,
    replyMode: { kind: 'mentions' },
    members: [{ botId: 'bot-1', sessionId: 'session-1' }],
    ...overrides
  }
}

describe('publishBotGroups cleanup field updates', () => {
  it('notifies subscribers when archive, keep, activity, or timer reset fields change', () => {
    const listener = vi.fn()
    const unsubscribe = subscribeToBotGroupChanges(listener)
    try {
      const base = makeGroup()
      publishBotGroups([base])
      listener.mockClear()

      const cases: Partial<BotGroup>[] = [
        { archivedAt: 2000 },
        { keepFromCleanup: true },
        { lastActivityAt: 3000 },
        { archiveTimerResetAt: 4000 }
      ]

      let current = base
      for (const patch of cases) {
        current = { ...current, ...patch }
        publishBotGroups([current])
        expect(listener).toHaveBeenCalledTimes(1)
        expect(readBotGroups()[0]).toMatchObject(patch)
        listener.mockClear()
      }

      publishBotGroups([{ ...current }])
      expect(listener).not.toHaveBeenCalled()
    } finally {
      unsubscribe()
    }
  })
})
