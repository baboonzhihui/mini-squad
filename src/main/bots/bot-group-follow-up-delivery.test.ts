import { expect, it, vi } from 'vitest'
import type { StructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-host'
import { eventually } from '../native-chat/agent-session-wire/host/testing/structured-agent-session-queued-message-rig-provider.test-fixture'
import { mintAgentSessionOperationId } from '../runtime/orchestration/mailbox/structured-pointer/structured-pointer-operation-id'
import { deliverTurn } from './bot-group-delivery'
import { openLiveRoom } from './bot-group-live-room.test-fixture'

const SENT_AT = Date.parse('2026-12-01T09:00:00Z')

const holder: { host?: () => StructuredAgentSessionHost } = vi.hoisted(() => ({}))
vi.mock('./bot-structured-host', async (load) => ({
  ...(await load<Record<string, unknown>>()),
  requireStructuredHost: async () => holder.host!()
}))

async function followUpRoom(steering?: 'inject' | 'queue') {
  const room = await openLiveRoom(steering)
  holder.host = () => room.rig.host
  return room
}

it("hands the owner's post to the running turn once", async () => {
  const { groups, post, said, cardOf, working } = await followUpRoom()
  await working()
  const added = await post('@Scout For four people.')
  await eventually(() => expect(said()).toHaveLength(2))
  expect(said()[1]).toContain('For four people.')
  // A replay after a crash finds it sent.
  await deliverTurn(groups, added, added.turns[0]!)
  expect(said()).toHaveLength(2)
  expect((await cardOf(added.id))?.state).not.toBe('waiting')
})

it.each([
  ['the setting says queue', 'inject'],
  ['the agent takes nothing mid-turn', 'queue']
] as const)('waits behind the running turn when %s', async (why, steering) => {
  const { settings, post, said, turn, turnOf, waiting, working } = await followUpRoom(steering)
  if (why === 'the setting says queue') {
    settings.botFollowUps = 'queue'
  }
  const work = await working()
  const added = await post('@Scout For four people.')
  await waiting(added.id)
  expect(said()).toHaveLength(1)
  await turn(turnOf(work.id).operationId, 'success')
  await eventually(() => expect(said()).toHaveLength(2))
})

it("never joins a hand-off to a turn that is running, and joins the owner's post to one", async () => {
  const { groups, store, group, said, cardOf, post, turn, turnOf, rig } = await followUpRoom()
  const handOff = (id: string, operationId: string) =>
    store.append(
      {
        id,
        groupId: group.id,
        author: { kind: 'bot', id: 'sage', name: 'Sage' },
        text: 'Sage asked Scout',
        createdAt: 1,
        rootRequestId: 'request',
        rootSequence: 1,
        requester: { id: 'sage', name: 'Sage' },
        mentioned: true,
        turns: [
          {
            operationId,
            botId: 'scout',
            botName: 'Scout',
            avatar: null,
            agent: 'claude',
            sessionId: group.members[0]!.sessionId
          }
        ]
      },
      new Map([[operationId, '[]']])
    )
  const first = handOff('first', mintAgentSessionOperationId(SENT_AT))
  void deliverTurn(groups, first, first.turns[0]!)
  await eventually(() => expect(said()).toHaveLength(1))
  await turn(turnOf('first').operationId, 'running')
  await rig.settleAccepted(turnOf('first').operationId, 'first')

  const second = handOff('second', mintAgentSessionOperationId(SENT_AT))
  void deliverTurn(groups, second, second.turns[0]!)
  await eventually(async () =>
    expect(await cardOf('second')).toMatchObject({ state: 'waiting', deliveryMode: 'queue' })
  )
  expect(said()).toHaveLength(1)

  await post('@Scout For four people.')
  await eventually(() => expect(said()).toHaveLength(2))
  expect(said()[1]).toContain('For four people.')
})

it.each(['paused', 'agent off'] as const)('does not reach a busy bot that is %s', async (state) => {
  const { bots, settings, post, said, turnOf, working } = await followUpRoom()
  await working()
  if (state === 'paused') {
    bots[0]!.paused = true
  } else {
    settings.disabledTuiAgents = ['claude']
  }
  const added = await post('@Scout For four people.')
  await eventually(() =>
    expect(turnOf(added.id).failure?.code).toBe(
      state === 'paused' ? 'groupBotPausedNotStarted' : 'groupBotAgentDisabled'
    )
  )
  expect(said()).toHaveLength(1)
})
