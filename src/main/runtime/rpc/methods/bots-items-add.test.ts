// Boundary invariant: a plan's item reaches only members of the caller's own room, and starts nobody.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { BotItemsStore } from '../../../bots/bot-items-store'
import { addItem } from './bots-items-add'

const BOTS = ['lead', 'dev', 'outsider'].map((id) => ({ id, name: id }))
const room = {
  members: [
    { botId: 'lead', sessionId: 'room-lead' },
    { botId: 'dev', sessionId: 'room-dev' }
  ]
}
const sendToBot = vi.hoisted(() => vi.fn())
vi.mock('./orchestration/messaging/bot-request-send', () => ({ sendToBot }))
vi.mock('./orchestration/messaging/bot-turn-origin', () => ({
  readBotTurnStart: async () => ({ place: null, actsFor: null })
}))
vi.mock('../../../bots/bot-item-access', () => ({ botItemPeopleOfChat: () => null }))
vi.mock('../../../bots/bot-group-runtime', () => ({
  runtimeBotGroups: () => ({
    store: {
      memberOf: (sessionId: string) => (sessionId === 'room-lead' ? { group: room } : null)
    },
    runtime: { bots: { list: () => BOTS } }
  })
}))
vi.mock('./bots-items-write-support', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  writerOf: ({ callerSessionId }: { callerSessionId: string }) => ({
    bot: BOTS[0],
    actor: { kind: 'bot', botId: 'lead', chatId: callerSessionId },
    sessionId: callerSessionId,
    source: { kind: 'home', title: null },
    actsForAccounts: null
  }),
  writeResult: async (_context: unknown, outcome: unknown) => outcome
}))

describe('bot item add --no-wake', () => {
  let store: BotItemsStore
  const add = (forBot: string, callerSessionId: string) => {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the add reads only these fields of the context.
    const context = {
      runtime: {
        bots: { list: () => BOTS },
        getOrchestrationDb: () => ({}),
        botItems: {
          store: () => store,
          chatRootOf: (id: string) => id,
          chatTitleOf: () => null,
          chatSource: () => ({ kind: 'home', title: null })
        }
      }
    } as unknown as Parameters<typeof addItem>[1]
    return addItem({ title: 'Login page', forBot, callerSessionId, noWake: true }, context)
  }
  beforeEach(() => {
    store = BotItemsStore.open(':memory:')
    sendToBot.mockReset()
  })

  it("lists the item in the member's chat of the room and sends nothing", async () => {
    await add('bot:dev', 'room-lead')
    expect(store.byNumber(1)).toMatchObject({
      title: 'Login page',
      ownerBotId: 'dev',
      chatId: 'room-dev',
      status: 'planned',
      madeBy: { botId: 'lead', chatId: 'room-lead' }
    })
    expect(sendToBot).not.toHaveBeenCalled()
  })

  it('refuses a bot outside the room, and a caller in no room', async () => {
    await expect(add('bot:outsider', 'room-lead')).rejects.toThrow('not in this group')
    await expect(add('bot:dev', 'lead-home')).rejects.toThrow('only from a group')
    expect(store.byNumber(1)).toBeNull()
  })
})
