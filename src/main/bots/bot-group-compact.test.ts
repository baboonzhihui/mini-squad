import { randomUUID } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { expect, it, onTestFinished, vi } from 'vitest'
import { AgentSessionAttachmentStore } from '../native-chat/agent-session-attachments/agent-session-attachment-store'
import { setAgentSessionAttachmentStore } from '../native-chat/agent-session-attachments/agent-session-attachment-store-registry'
import type { StructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-host'
import { eventually } from '../native-chat/agent-session-wire/host/testing/structured-agent-session-queued-message-rig-provider.test-fixture'
import {
  LIVE_ROOM_COMPUTER as COMPUTER,
  LIVE_ROOM_SESSION as SESSION,
  openLiveRoom
} from './bot-group-live-room.test-fixture'
import { stopBotGroup } from './bot-group-stop'

const holder: { host?: () => StructuredAgentSessionHost } = vi.hoisted(() => ({}))
vi.mock('./bot-structured-host', async (load) => ({
  ...(await load<Record<string, unknown>>()),
  requireStructuredHost: async () => holder.host!()
}))

async function compactRoom() {
  const room = await openLiveRoom()
  holder.host = () => room.rig.host
  return room
}

it('compacts the member it names and still hands it the posts from before', async () => {
  const { rig, post, turnOf, compactions, said } = await compactRoom()
  await post('We land at 14:10.')
  const command = await post('@Scout /compact keep the dates')
  await compactions(1)
  expect(rig.compact.mock.calls[0]![0].command).toMatchObject({ instructions: 'keep the dates' })
  expect(rig.dispatch).not.toHaveBeenCalled()
  rig.finishCompact()

  await post('@Scout When do we land?')
  await eventually(() => expect(said()).toHaveLength(1))
  expect(said()[0]).toContain('We land at 14:10.')
  expect(said()[0]).not.toContain('/compact')
  expect(turnOf(command.id).error).toBeUndefined()
})

it('waits behind running work, runs each of two in turn, and no later post steers into one', async () => {
  const { turn, rig, post, turnOf, waiting, compactions, said } = await compactRoom()
  const work = await post('@Scout Book a table.')
  await eventually(() => expect(said()).toHaveLength(1))
  await turn(turnOf(work.id).operationId, 'running')
  await rig.settleAccepted(turnOf(work.id).operationId, 'table')
  const first = await post('@Scout /compact')
  await waiting(first.id)
  // The agent takes words mid-work, yet the command never asks to join the running turn.
  expect(await rig.journal().queuedMessages.get(turnOf(first.id).operationId)).toMatchObject({
    deliveryMode: 'queue'
  })
  const second = await post('@Scout /compact')
  await waiting(second.id)
  expect(rig.compact).not.toHaveBeenCalled()

  await turn(turnOf(work.id).operationId, 'success')
  await compactions(1)
  await waiting(second.id)
  const later = await post('@Scout And a taxi.')
  await waiting(later.id)
  rig.finishCompact()
  await compactions(2)
  expect(said()).toHaveLength(1)
  rig.finishCompact()
  await eventually(() => expect(said()).toHaveLength(2))
  expect(await rig.journal().queuedMessages.list()).toEqual([])
})

it.each([
  ['a Stop', 'groupTurnInactive'],
  ['its member leaving', 'groupTurnInactive'],
  ['its bot pausing', 'groupBotPausedNotStarted'],
  ['its group going', null]
] as const)('leaves no card behind after %s while it waits', async (what, failure) => {
  const { bots, groups, store, group, rig, post, turnOf, waiting, said } = await compactRoom()
  const work = await post('@Scout Book a table.')
  await eventually(() => expect(said()).toHaveLength(1))
  const command = await post('@Scout /compact')
  await waiting(command.id)
  if (what === 'a Stop') {
    await groups.stop(group.id, 'scout')
  } else if (what === 'its bot pausing') {
    bots[0]!.paused = true
    await stopBotGroup(groups, group.id, 'scout', undefined, { reason: 'paused' })
  } else {
    if (what === 'its group going') {
      store.deleteGroup(group.id)
    } else {
      await groups.update({ groupId: group.id, revision: 1, botIds: ['sage'] })
      expect(turnOf(command.id)).toMatchObject({ revoked: true })
    }
    await rig.settleAccepted(work.turns[0]!.operationId, 'table')
  }
  // Idle compaction skips a chat with a card still listed.
  await eventually(async () => expect(await rig.journal().queuedMessages.list()).toEqual([]))
  expect(rig.compact).not.toHaveBeenCalled()
  if (failure) {
    expect(turnOf(command.id).failure).toMatchObject({ code: failure })
  }
})

it('runs after the work before it fails', async () => {
  const { turn, rig, post, turnOf, waiting, compactions, said } = await compactRoom()
  const work = await post('@Scout Book a table.')
  await eventually(() => expect(said()).toHaveLength(1))
  await turn(turnOf(work.id).operationId, 'running')
  await rig.settleAccepted(turnOf(work.id).operationId, 'table')
  const command = await post('@Scout /compact')
  await waiting(command.id)
  await turn(turnOf(work.id).operationId, 'failure')
  await compactions(1)
})

it('runs once after a restart while it waits', async () => {
  const { groups, rig, post, waiting, compactions, said } = await compactRoom()
  await post('@Scout Book a table.')
  await eventually(() => expect(said()).toHaveLength(1))
  const command = await post('@Scout /compact')
  await waiting(command.id)
  // The rig leaves the crashed host running; the process it stands for is gone.
  rig.host.stopDelivery()
  await rig.crashRestartHostFromDisk()
  groups.resumePending()
  await rig.host.history({ sessionId: SESSION, direction: 'tail' })
  await compactions(1)
})

it('says a member on another computer cannot be compacted from here, and asks it nothing', async () => {
  const { post } = await compactRoom()
  const { turns, remoteAsks } = await post('@Atlas /compact')
  expect(turns).toEqual([])
  expect(remoteAsks).toMatchObject([
    {
      state: 'failed',
      error: "Atlas runs on Studio Mac, so it can't be compacted from here.",
      failure: { code: 'groupRemoteCompact', params: { name: 'Atlas', host: COMPUTER } }
    }
  ])
})

it('keeps a post with an image a message', async () => {
  const { rig, post, said } = await compactRoom()
  const image = join(rig.root, randomUUID(), 'map.png')
  await mkdir(dirname(image))
  await writeFile(image, 'png')
  onTestFinished(() => setAgentSessionAttachmentStore(null))
  setAgentSessionAttachmentStore(
    new AgentSessionAttachmentStore(rig.root, { hasSession: () => true }),
    async () => {}
  )
  await post('@Scout /compact', { images: [image] })
  await eventually(() => expect(said()).toHaveLength(1))
  expect(rig.compact).not.toHaveBeenCalled()
})

it('compacts the bot picked in Replies, whoever its instructions name', async () => {
  const { store, group, rig, post, compactions } = await compactRoom()
  store.put({ ...group, replyMode: { kind: 'bot', botId: 'scout' } })
  const { turns } = await post('/compact keep what @Sage said')
  expect(turns.map((turn) => turn.botId)).toEqual(['scout'])
  await compactions(1)
  expect(rig.compact.mock.calls[0]![0].command).toMatchObject({
    instructions: 'keep what @Sage said'
  })
})

it('refuses a compact that names nobody in a room that answers only mentions', async () => {
  const { post } = await compactRoom()
  await expect(post('/compact')).rejects.toMatchObject({
    data: { botFailure: { code: 'groupReplierNotMember' } }
  })
})

it("lets a compact typed in the member's own chat wait there, unlike words nobody vouches for", async () => {
  const { groups } = await compactRoom()
  const queued = (body: object) => () => groups.assertQueuedMessageAllowed(SESSION, 'typed', body)
  expect(queued({ command: { name: 'compact' } })).not.toThrow()
  expect(queued({})).toThrow()
})
