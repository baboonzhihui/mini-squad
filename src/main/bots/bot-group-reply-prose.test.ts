import { describe, expect, it } from 'vitest'
import { botGroupHandoffTargets } from './bot-group-reply-prose'

const bots = [
  { id: 'lead', name: '技术经理' },
  { id: 'dev', name: '前端' },
  { id: 'qa', name: '测试' }
]
const room = { members: bots.map(({ id }) => ({ botId: id, sessionId: `s-${id}` })) }
const block = (next: string) =>
  [
    '- 目标：做好待办网页',
    '- 已完成：计划已排好',
    '- 变更文件：`index.html`',
    `- 待接力事项：${next}`,
    '- 约束与边界：不装依赖',
    '- 验收标准：能打开'
  ].join('\n')
const woken = async (reply: string) =>
  (await botGroupHandoffTargets(reply, room, bots, 'lead')).map(({ id }) => id)

describe('who a hand-off wakes', () => {
  it('leaves out a member the block only names for later', async () => {
    expect(await woken(`先做页面。\n\n@前端\n\n${block('做完后交给 @测试 验收')}`)).toEqual(['dev'])
  })

  it('still wakes members named only in the block, and all named beside it', async () => {
    expect(await woken(block('请 @前端 开工'))).toEqual(['dev'])
    expect(await woken(`@前端 @测试 一起看。\n\n${block('开工')}`)).toEqual(['dev', 'qa'])
  })
})
