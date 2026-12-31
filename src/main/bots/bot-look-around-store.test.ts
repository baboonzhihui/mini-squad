import { expect, it } from 'vitest'
import { BotLookAroundStore } from './bot-look-around-store'

it('keeps the runs and tidy-ups of a record written while bots still looked around', async () => {
  let saved = JSON.stringify({
    bots: {
      'bot-1': {
        armedAt: 1,
        runs: [{ sessionId: 'look-1', startedAt: 2, endedAt: 3 }],
        pastSessionIds: ['look-0'],
        suggestions: [
          {
            id: 's1',
            title: 'Commit it',
            why: 'It waits',
            ask: 'Commit it',
            createdAt: 3,
            runSessionId: 'look-1',
            status: 'open'
          }
        ],
        dismissals: [{ title: 'Old', at: 1 }],
        seenAt: 4,
        tidyUp: { runs: [{ sessionId: 'tidy-1', startedAt: 5, endedAt: 6 }], through: 5 }
      }
    }
  })
  const open = () =>
    new BotLookAroundStore(
      {
        read: () => saved,
        write: async (text) => {
          saved = text
        }
      },
      () => {}
    )
  const store = open()
  // An old look's chat stays known as one, so it can still only read and lists nowhere.
  expect(store.botOfLook('look-1')).toBe('bot-1')
  expect(store.botOfLook('look-0')).toBe('bot-1')
  expect(store.botOfTidyUp('tidy-1')).toBe('bot-1')
  store.addReplyOnlySession('bot-1', 'question-1')
  await store.flushed()
  const reopened = open()
  expect(reopened.botOfLook('look-1')).toBe('bot-1')
  expect(reopened.get('bot-1').tidyUp?.through).toBe(5)
  expect(reopened.botOfTidyUp('question-1')).toBe('bot-1')
  expect(saved).not.toContain('Commit it')
})
