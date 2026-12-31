import { randomUUID } from 'node:crypto'
import { expect, onTestFinished } from 'vitest'
import { agentJournalSubmissionKey } from '../../shared/agent-session/journal/agent-session-journal-item-key'
import { AGENT_JOURNAL_THREAD_SCOPE } from '../../shared/agent-session/journal/agent-session-journal-types'
import type { BotGroup } from '../../shared/bots/bot-group'
import { HOST_TEST_THREAD } from '../native-chat/agent-session-wire/host/testing/structured-agent-session-host-test-data.test-fixture'
import { createQueuedMessageTestRig } from '../native-chat/agent-session-wire/host/testing/structured-agent-session-queued-message-rig.test-fixture'
import { eventually } from '../native-chat/agent-session-wire/host/testing/structured-agent-session-queued-message-rig-provider.test-fixture'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { OrchestrationDb } from '../runtime/orchestration/db/orchestration-db'
import { assertBotGroupQueuedMessageAllowed, runtimeBotGroups } from './bot-group-runtime'

export const LIVE_ROOM_SESSION = 'bot-group-member-scout'
export const LIVE_ROOM_COMPUTER = 'Studio Mac'

/** Scout sits on a real session host with a scripted agent; Sage shares the room and Atlas is remote. */
export async function openLiveRoom(steering: 'inject' | 'queue' = 'inject') {
  const bots = ['scout', 'sage'].map((id) => ({
    id,
    name: id === 'scout' ? 'Scout' : 'Sage',
    avatar: null,
    agent: 'claude',
    hostId: 'local',
    folder: id,
    paused: false
  }))
  const settings: { botFollowUps?: 'queue' | 'steer'; disabledTuiAgents: string[] } = {
    disabledTuiAgents: []
  }
  const db = new OrchestrationDb(':memory:')
  onTestFinished(() => db.close())
  const ports = {
    bots: { assertEnabled() {}, enabled: () => true, list: () => bots },
    ensureStructuredAgentSessionHost: async () => {},
    getOrchestrationDb: () => db,
    getExistingOrchestrationDbForReceipts: () => db,
    listProjects: () => [],
    notifyBotGroupsChanged: () => {},
    requireStore: () => ({ getSettings: () => settings })
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: a room needs only these runtime ports.
  const groups = runtimeBotGroups(ports as unknown as OrcaRuntimeService)
  const { store } = groups
  const rig = await createQueuedMessageTestRig({
    sessionId: LIVE_ROOM_SESSION,
    agent: 'claude',
    restartable: true,
    wrapAdapter: (scripted) => ({ ...scripted, steeringMode: () => steering }),
    hostDeps: {
      assertQueuedMessageAllowed: (session, id, body) =>
        assertBotGroupQueuedMessageAllowed(groups.runtime, session, id, body)
    }
  })
  onTestFinished(() => rig.dispose())
  const group: BotGroup = {
    id: 'release',
    name: 'Release',
    hostId: 'local',
    revision: 1,
    folder: 'release',
    folderWorkspaceId: 'home-release',
    createdAt: 0,
    replyMode: { kind: 'mentions' },
    members: [
      { botId: 'scout', sessionId: LIVE_ROOM_SESSION },
      { botId: 'sage', sessionId: 'bot-group-member-sage' }
    ],
    remoteMembers: [
      {
        environmentId: 'env-studio',
        botId: 'atlas',
        chatSessionId: 'atlas-home',
        computer: LIVE_ROOM_COMPUTER,
        joinedAfter: 0,
        name: 'Atlas',
        avatar: null,
        agent: 'claude'
      }
    ]
  }
  store.put(group)
  const post = (text: string, rest: { images?: string[] } = {}) =>
    groups.send({
      ...rest,
      groupId: group.id,
      messageId: randomUUID(),
      text,
      revision: store.get(group.id).revision
    })
  const turnOf = (id: string) => store.message(id)!.turns[0]!
  const cardOf = (id: string) => rig.journal().queuedMessages.get(turnOf(id).operationId)
  const waiting = (id: string) =>
    eventually(async () => expect(await cardOf(id)).toMatchObject({ state: 'waiting' }))
  const compactions = (times: number) =>
    eventually(() => expect(rig.compact).toHaveBeenCalledTimes(times))
  /** Room words the agent was handed, newest last. */
  const said = () =>
    rig.dispatch.mock.calls.map(([{ body }]) =>
      body.blocks.map((block) => (block.type === 'text' ? block.text : '')).join('')
    )
  /** The turn a post opened, as the agent reports it. */
  const turn = async (operationId: string, state: 'running' | 'success' | 'failure') => {
    rig.providerEvents().appendItem(
      { provider: 'claude', sessionId: HOST_TEST_THREAD, uuid: 'work' },
      {
        kind: 'turn',
        turnId: 'work',
        ...(state === 'running' ? { state } : { state: 'completed', outcome: state }),
        userItemId: agentJournalSubmissionKey(operationId)
      },
      { turnScope: AGENT_JOURNAL_THREAD_SCOPE }
    )
    rig.providerEvents().publish()
    await rig.host.flushStreamedEvents(LIVE_ROOM_SESSION)
  }
  /** Scout busy with a post, its turn running. */
  const working = async (text = '@Scout Book a table.') => {
    const work = await post(text)
    await eventually(() => expect(said()).toHaveLength(1))
    await turn(turnOf(work.id).operationId, 'running')
    await rig.settleAccepted(turnOf(work.id).operationId, 'table')
    return work
  }
  return {
    bots,
    settings,
    groups,
    store,
    group,
    rig,
    post,
    turnOf,
    cardOf,
    waiting,
    compactions,
    said,
    turn,
    working
  }
}
