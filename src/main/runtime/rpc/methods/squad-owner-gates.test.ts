import { beforeEach, describe, expect, it, vi } from 'vitest'
import { MOBILE_RPC_METHOD_ALLOWLIST } from '../server/runtime-rpc-mobile-method-allowlist'
import { SQUAD_METHODS } from './squad'

const calls = vi.hoisted(() => ({
  groups: vi.fn(async () => []),
  bots: vi.fn(async () => []),
  addCommon: vi.fn(async () => []),
  apply: vi.fn(async () => ({ group: { id: 'group-1' }, created: 0, reused: 0 })),
  status: vi.fn(async () => ({ available: false, reason: 'no_engine' })),
  history: vi.fn(async () => ({ sessionId: null, agent: null, messages: [] })),
  send: vi.fn(async () => undefined)
}))

vi.mock('../../../squad/squad-groups-status', () => ({ readSquadGroupsStatus: calls.groups }))
vi.mock('../../../squad/squad-bots-apply', () => ({ applySquadBotOperations: calls.bots }))
vi.mock('../../../squad/squad-roles-to-bots', () => ({ addCommonSquadBots: calls.addCommon }))
vi.mock('../../../squad/squad-proposal-apply', () => ({ applySquadProposal: calls.apply }))
vi.mock('../../../squad/squad-manager-status', () => ({ readSquadManagerStatus: calls.status }))
vi.mock('../../../squad/squad-manager-runtime', () => ({
  readSquadManagerHistory: calls.history,
  sendSquadManagerMessage: calls.send
}))

const OWNER_CALLS: [string, unknown][] = [
  ['squad.groups.status', {}],
  ['squad.bots.apply', { operations: [], soulBases: {} }],
  ['squad.bots.addCommon', {}],
  ['squad.proposal.apply', { proposal: {} }],
  ['squad.manager.status', {}],
  ['squad.manager.history', {}],
  ['squad.manager.send', { text: '组队' }]
]

const OWNER_ONLY_CALLS: [string, unknown][] = [
  ...OWNER_CALLS,
  ['squad.cleanup.groups', {}],
  ['squad.cleanup.project', { repoId: 'repo-1' }],
  ['squad.cleanup.mergeGroup', { groupId: 'group-1', head: 'a' }],
  ['squad.cleanup.mergeCopy', { repoId: 'repo-1', path: '/copy', head: 'a' }],
  ['squad.cleanup.removeCopy', { repoId: 'repo-1', path: '/copy' }],
  ['squad.cleanup.removeWorktree', { repoId: 'repo-1', path: '/copy' }],
  ['squad.cleanup.removeBranch', { repoId: 'repo-1', name: 'work' }]
]

const methodByName = new Map<string, (typeof SQUAD_METHODS)[number]>(
  SQUAD_METHODS.map((method) => [method.name, method])
)
type Handler = (params: unknown, context: unknown, emit?: (frame: unknown) => void) => unknown

function invoke(
  name: string,
  params: unknown,
  caller: unknown,
  callerScope: unknown = { kind: 'owner' }
): unknown {
  const method = methodByName.get(name)
  expect(method, name).toBeDefined()
  return (method!.handler as Handler)(params, { caller, callerScope, runtime: {} }, () => {})
}

beforeEach(() => {
  vi.clearAllMocks()
})

describe('squad owner-only RPC boundaries', () => {
  it('shares none of them with a teammate', () => {
    for (const [name] of OWNER_ONLY_CALLS) {
      expect(methodByName.get(name), name).toMatchObject({ share: 'not-shared' })
    }
  })

  it('refuses agents, phones and shared scopes before any side effect', async () => {
    const strangers: [unknown, unknown?][] = [
      [{ kind: 'local-cli' }],
      [{ kind: 'paired-device', deviceId: 'phone-1', agent: true }],
      [{ kind: 'desktop' }, { kind: 'mobile' }],
      [{ kind: 'desktop' }, { kind: 'bot-share', botId: 'bot-1', accountId: 'account-1' }],
      [
        { kind: 'paired-device', deviceId: 'phone-1' },
        { kind: 'bot-share', botId: 'bot-1', accountId: 'account-1', workspaceTier: true }
      ]
    ]
    for (const [caller, scope] of strangers) {
      for (const [name, params] of OWNER_ONLY_CALLS) {
        await expect(Promise.resolve(invoke(name, params, caller, scope)), name).rejects.toThrow(
          'Only the owner'
        )
      }
    }
    for (const fn of Object.values(calls)) {
      expect(fn).not.toHaveBeenCalled()
    }
  })

  it('lets the desktop owner and a human paired device through', async () => {
    for (const caller of [{ kind: 'desktop' }, { kind: 'paired-device', deviceId: 'phone-1' }]) {
      for (const [name, params] of OWNER_CALLS) {
        await expect(Promise.resolve(invoke(name, params, caller)), name).resolves.not.toThrow()
      }
    }
    for (const fn of Object.values(calls)) {
      expect(fn).toHaveBeenCalledTimes(2)
    }
  })

  it('allowlists only squad.handoff.resetCircuitBreaker for mobile among squad.* methods', () => {
    const mobileSquadMethods = [...MOBILE_RPC_METHOD_ALLOWLIST].filter((name) =>
      name.startsWith('squad.')
    )
    expect(mobileSquadMethods).toEqual(['squad.handoff.resetCircuitBreaker'])
  })
})
