import { beforeEach, describe, expect, it, vi } from 'vitest'
import { SQUAD_METHODS } from './squad'

const calls = vi.hoisted(() => ({
  list: vi.fn(async () => []),
  save: vi.fn(async (role: unknown) => role),
  delete: vi.fn(async () => ({ ok: true as const })),
  apply: vi.fn(async () => ({
    group: { id: 'group-1', name: '群' },
    created: 0,
    reused: 0,
    botIds: []
  })),
  status: vi.fn(async () => ({ available: false, reason: 'no_engine' })),
  history: vi.fn(async () => ({ sessionId: null, agent: null, messages: [] })),
  reset: vi.fn(async () => ({ sessionId: 's-new', agent: 'claude' })),
  send: vi.fn(async () => undefined)
}))

vi.mock('../../../squad/squad-role-library', () => ({
  defaultSquadRoleLibrary: () => ({
    list: calls.list,
    save: calls.save,
    delete: calls.delete
  })
}))
vi.mock('../../../squad/squad-proposal-apply', () => ({ applySquadProposal: calls.apply }))
vi.mock('../../../squad/squad-manager-runtime', () => ({
  readSquadManagerStatus: calls.status,
  readSquadManagerHistory: calls.history,
  resetSquadManagerConversation: calls.reset,
  sendSquadManagerMessage: calls.send
}))

const role = {
  id: 'custom-role',
  source: 'custom',
  name: '自定义角色',
  handle: '自定义',
  purpose: '职责',
  skills: ['status-brief'],
  defaultAgent: 'claude'
}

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
  const privateMethods = [
    'squad.roles.list',
    'squad.roles.save',
    'squad.roles.delete',
    'squad.proposal.apply',
    'squad.manager.status',
    'squad.manager.history',
    'squad.manager.reset',
    'squad.manager.send'
  ] as const

  it('marks every new manager, role and apply method not-shared', () => {
    for (const name of privateMethods) {
      const method = methodByName.get(name)
      expect(method, name).toBeDefined()
      expect((method as unknown as { share?: string }).share, name).toBe('not-shared')
    }
  })

  it('rejects both local CLI agents and paired-device agents before any side effect', async () => {
    const agentCallers = [
      { kind: 'local-cli' },
      { kind: 'paired-device', deviceId: 'phone-1', agent: true }
    ]
    const callsByMethod: [string, unknown][] = [
      ['squad.roles.list', {}],
      ['squad.roles.save', { role }],
      ['squad.roles.delete', { id: 'custom-role' }],
      ['squad.proposal.apply', { proposal: {} }],
      ['squad.manager.status', {}],
      ['squad.manager.history', {}],
      ['squad.manager.reset', {}],
      ['squad.manager.send', { text: '组队' }]
    ]
    for (const caller of agentCallers) {
      for (const [name, params] of callsByMethod) {
        await expect(
          Promise.resolve(invoke(name, params, caller)),
          `${caller.kind} ${name}`
        ).rejects.toThrow('Only the owner')
      }
    }
    for (const fn of Object.values(calls)) {
      expect(fn).not.toHaveBeenCalled()
    }
  })

  it('rejects mobile and shared-agent scopes even when the transport caller looks human', async () => {
    const scopes = [
      { kind: 'mobile' },
      { kind: 'mobile', delegated: true },
      { kind: 'bot-share', botId: 'bot-1', accountId: 'account-1' },
      { kind: 'bot-share', botId: 'bot-1', accountId: 'account-1', workspaceTier: true }
    ]
    for (const callerScope of scopes) {
      await expect(
        Promise.resolve(invoke('squad.roles.list', {}, { kind: 'desktop' }, callerScope))
      ).rejects.toThrow('Only the owner')
      await expect(
        Promise.resolve(
          invoke(
            'squad.proposal.apply',
            { proposal: {} },
            { kind: 'paired-device', deviceId: 'phone-1' },
            callerScope
          )
        )
      ).rejects.toThrow('Only the owner')
    }
    expect(calls.list).not.toHaveBeenCalled()
    expect(calls.apply).not.toHaveBeenCalled()
  })

  it('lets the desktop owner and a human paired device through the gate', async () => {
    const ownerCallers = [{ kind: 'desktop' }, { kind: 'paired-device', deviceId: 'phone-1' }]
    for (const caller of ownerCallers) {
      await expect(Promise.resolve(invoke('squad.roles.list', {}, caller))).resolves.toEqual({
        roles: []
      })
      await expect(Promise.resolve(invoke('squad.roles.save', { role }, caller))).resolves.toEqual({
        role
      })
      await expect(
        Promise.resolve(invoke('squad.roles.delete', { id: 'custom-role' }, caller))
      ).resolves.toEqual({ ok: true })
      await expect(
        Promise.resolve(invoke('squad.proposal.apply', { proposal: { version: 1 } }, caller))
      ).resolves.toMatchObject({ created: 0, reused: 0 })
      await expect(
        Promise.resolve(invoke('squad.manager.status', {}, caller))
      ).resolves.toMatchObject({ available: false })
      await expect(
        Promise.resolve(invoke('squad.manager.history', {}, caller))
      ).resolves.toMatchObject({ messages: [] })
      await expect(
        Promise.resolve(invoke('squad.manager.reset', {}, caller))
      ).resolves.toMatchObject({ sessionId: 's-new' })
      await expect(
        Promise.resolve(invoke('squad.manager.send', { text: '组队' }, caller))
      ).resolves.toBeUndefined()
    }
    expect(calls.list).toHaveBeenCalledTimes(2)
    expect(calls.apply).toHaveBeenCalledTimes(2)
    expect(calls.send).toHaveBeenCalledTimes(2)
  })
})
