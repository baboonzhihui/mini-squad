import { describe, expect, it } from 'vitest'
import { parseSquadManagerReply, stripSquadManagerBlocks } from './squad-manager-reply'

const block = (fence: string, value: unknown) =>
  `先看方案\n\n\`\`\`${fence}\n${typeof value === 'string' ? value : JSON.stringify(value)}\n\`\`\`\n\n请确认`

const proposal = {
  version: 2,
  proposalId: 'team-1',
  groupName: '结账页',
  projectId: 'p1',
  members: [
    { kind: 'existing', key: 'fe', botId: 'b1' },
    { kind: 'new', key: 'data', bot: { name: '数据分析', purpose: '核对指标', agent: 'claude' } }
  ]
}
const action = (operations: unknown[]) => ({ version: 1, actionId: 'bot-1', operations })

describe('squad manager reply', () => {
  it('reads each card and leaves only the words to show', () => {
    const group = parseSquadManagerReply(block('squad-proposal', proposal))
    expect(group.displayText).toBe('先看方案\n\n请确认')
    expect(group.proposal?.members[1]).toMatchObject({ bot: { name: '数据分析', skills: [] } })

    const bots = parseSquadManagerReply(
      block('squad-bot', action([{ action: 'update', botId: 'b1', agent: 'codex', model: null }]))
    )
    expect(bots.botAction?.operations).toEqual([
      { action: 'update', botId: 'b1', agent: 'codex', model: null }
    ])
  })

  it('reads a card a model wrote in a plain json block, and leaves other json alone', () => {
    const parsed = parseSquadManagerReply(
      block('json', action([{ action: 'delete', botId: 'b1' }]))
    )
    expect(parsed).toMatchObject({
      displayText: '先看方案\n\n请确认',
      botAction: { operations: [{ action: 'delete', botId: 'b1' }] }
    })
    const example = block('json', { port: 3000 })
    expect(parseSquadManagerReply(example)).toEqual({ displayText: example })
  })

  it('reads what to remember beside a card', () => {
    const text = `${block('squad-memory', { remember: ['默认用 Codex'] })}\n${block('squad-bot', action([{ action: 'delete', botId: 'b1' }]))}`
    expect(parseSquadManagerReply(text)).toMatchObject({
      memory: { remember: ['默认用 Codex'], forget: [] },
      botAction: { actionId: 'bot-1' }
    })
  })

  it('shows no half-written card while the reply streams', () => {
    expect(stripSquadManagerBlocks('好的\n```squad-bot\n{"version": 1, "op')).toBe('好的')
  })

  it("keeps the words of an earlier release's cards and drops the cards", () => {
    expect(
      parseSquadManagerReply(
        block('squad-proposal', { version: 1, members: [{ roleId: 'squad-pm' }] })
      )
    ).toEqual({ displayText: '先看方案\n\n请确认' })
    expect(parseSquadManagerReply(block('squad-role', { version: 1 }))).toEqual({
      displayText: '先看方案\n\n请确认'
    })
  })

  it.each([
    [
      'a skill name that leaves the skills folder',
      [{ action: 'update', botId: 'b1', addSkills: ['../x'] }]
    ],
    ['a removed skill that leaves it', [{ action: 'update', botId: 'b1', removeSkills: ['..'] }]],
    ['a Windows device name', [{ action: 'update', botId: 'b1', addSkills: ['con'] }]],
    ['an update that changes nothing', [{ action: 'update', botId: 'b1' }]],
    [
      'one bot changed twice',
      [
        { action: 'delete', botId: 'b1' },
        { action: 'update', botId: 'b1', name: '新名字' }
      ]
    ]
  ])('refuses %s', (_what, operations) => {
    const parsed = parseSquadManagerReply(block('squad-bot', action(operations)))
    expect(parsed.botAction).toBeUndefined()
    expect(parsed.botActionError).toBeTruthy()
  })

  it('refuses a group that names one bot twice, and broken JSON', () => {
    const twice = {
      ...proposal,
      members: [proposal.members[0], { ...proposal.members[0], key: 'x' }]
    }
    expect(parseSquadManagerReply(block('squad-proposal', twice)).proposalError).toContain(
      '只能加入一次'
    )
    expect(parseSquadManagerReply(block('squad-proposal', '{')).proposalError).toContain('JSON')
  })
})
