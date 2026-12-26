import { expect, it } from 'vitest'
import type { SquadManagerReplyParsed } from '../../shared/bots/squad-manager-reply'
import { withCardIds } from './squad-manager-card-names'

it('turns the names a model wrote into ids, a full name before another bot’s short one', () => {
  const reply: SquadManagerReplyParsed = {
    displayText: '',
    proposal: {
      version: 2,
      proposalId: 'team-1',
      groupName: '结账页',
      projectId: 'demo-shop',
      members: [
        { kind: 'existing', key: 'a', botId: '测试' },
        { kind: 'existing', key: 'b', botId: '@前端' },
        { kind: 'existing', key: 'c', botId: '没有这个' }
      ]
    },
    botAction: {
      version: 1,
      actionId: 'bot-1',
      operations: [{ action: 'delete', botId: 'id-qa' }]
    }
  }
  const bots = [
    { id: 'id-engineer', name: '测试工程师', handle: '测试' },
    { id: 'id-qa', name: '测试' },
    { id: 'id-fe', name: '前端工程师', handle: '前端' }
  ]
  const { proposal, botAction } = withCardIds(reply, bots, [
    { id: 'repo:1', displayName: 'demo-shop' }
  ])
  expect(proposal?.projectId).toBe('repo:1')
  expect(proposal?.members).toMatchObject([
    { botId: 'id-qa' },
    { botId: 'id-fe' },
    { botId: '没有这个' }
  ])
  expect(botAction?.operations).toEqual([{ action: 'delete', botId: 'id-qa' }])
})
