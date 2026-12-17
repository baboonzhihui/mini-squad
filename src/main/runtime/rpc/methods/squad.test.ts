import { describe, expect, it } from 'vitest'
import {
  SquadManagerSendParams,
  SquadProposalApplyParams,
  SquadRolesSaveParams
} from '../../../../shared/rpc-contract/squad-params'
import { SQUAD_METHODS } from './squad'

const customRole = {
  id: 'data-engineer',
  source: 'custom',
  name: '数据工程师',
  handle: '数据',
  purpose: '负责数据管道与指标口径',
  skills: ['data-quality'],
  defaultAgent: 'codex'
}

describe('squad RPC methods', () => {
  it('refuses agent callers before touching roles, proposals or the manager session', async () => {
    const byName = new Map<string, (typeof SQUAD_METHODS)[number]>(
      SQUAD_METHODS.map((method) => [method.name, method])
    )
    const calls: [string, unknown][] = [
      ['squad.roles.list', {}],
      ['squad.roles.save', { role: customRole }],
      ['squad.roles.delete', { id: 'custom-role' }],
      ['squad.proposal.apply', { proposal: {} }],
      ['squad.manager.status', {}],
      ['squad.manager.history', {}],
      ['squad.manager.reset', {}],
      ['squad.manager.send', { text: '帮我组队' }]
    ]
    for (const [name, params] of calls) {
      const method = byName.get(name)
      expect(method, name).toBeDefined()
      const handler = method!.handler as (
        params: unknown,
        context: unknown,
        emit?: (frame: unknown) => void
      ) => unknown
      await expect(
        Promise.resolve(handler(params, { caller: { kind: 'local-cli' } }, () => {})),
        name
      ).rejects.toThrow('Only the owner')
      await expect(
        Promise.resolve(
          handler(
            params,
            { caller: { kind: 'paired-device', deviceId: 'device-1', agent: true } },
            () => {}
          )
        ),
        `${name} paired agent`
      ).rejects.toThrow('Only the owner')
      await expect(
        Promise.resolve(
          handler(
            params,
            {
              caller: { kind: 'desktop' },
              callerScope: { kind: 'bot-share', botId: 'b1', accountId: 'teammate' }
            },
            () => {}
          )
        ),
        `${name} teammate scope`
      ).rejects.toThrow('Only the owner')
    }
  })

  it('validates role save, proposal apply and manager send params', () => {
    expect(SquadRolesSaveParams.safeParse({ role: customRole }).success).toBe(true)
    expect(SquadRolesSaveParams.safeParse(customRole).success).toBe(true)
    expect(SquadRolesSaveParams.safeParse({ role: { ...customRole, id: '../evil' } }).success).toBe(
      false
    )
    expect(SquadProposalApplyParams.safeParse({ proposal: null }).success).toBe(false)
    expect(SquadProposalApplyParams.safeParse({ proposal: null, extra: true }).success).toBe(false)
    expect(SquadManagerSendParams.safeParse({ text: '   ' }).success).toBe(false)
    expect(SquadManagerSendParams.safeParse({ text: '组队', agent: 'codex' }).success).toBe(true)
    expect(SquadManagerSendParams.safeParse({ text: '组队', sessionId: 'forged' }).success).toBe(
      false
    )
  })
})
