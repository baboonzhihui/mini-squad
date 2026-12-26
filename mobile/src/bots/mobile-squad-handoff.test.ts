import { describe, expect, it } from 'vitest'
import type { NativeChatMessage } from '../../../src/shared/native-chat/native-chat-types'
import { withoutHandoffBlock } from './mobile-squad-handoff'

function assistantMessage(id: string, text: string): NativeChatMessage {
  return {
    id,
    role: 'assistant',
    blocks: [{ type: 'text', text }],
    timestamp: null,
    source: 'transcript'
  }
}

describe('withoutHandoffBlock', () => {
  it('extracts a fenced squad-handoff JSON block and keeps surrounding prose', () => {
    const message = assistantMessage(
      'm1',
      [
        '已完成开发，准备交接：',
        '```squad-handoff',
        JSON.stringify({
          goal: '修复手机首页问题',
          completed: '已过滤管家家目录',
          changedFiles: ['mobile/src/bots/host-bot-sections.ts'],
          nextAction: '请复测首页列表和搜索',
          constraints: '不提交不推送',
          acceptanceCriteria: '列表与搜索均不出现管家'
        }),
        '```'
      ].join('\n')
    )
    const result = withoutHandoffBlock([message])
    expect(result.handoffPayload).toEqual({
      goal: '修复手机首页问题',
      completed: '已过滤管家家目录',
      changedFiles: ['mobile/src/bots/host-bot-sections.ts'],
      nextAction: '请复测首页列表和搜索',
      constraints: '不提交不推送',
      acceptanceCriteria: '列表与搜索均不出现管家'
    })
    expect(result.shown).toHaveLength(1)
    expect(result.shown[0].blocks).toEqual([{ type: 'text', text: '已完成开发，准备交接：' }])
  })

  it('extracts a 6-field Markdown handoff list and removes empty message shells', () => {
    const message = assistantMessage(
      'm2',
      [
        '- **目标**：验证交接卡片',
        '- **已完成**：完成组件编写',
        '- **变更文件**：`mobile/src/bots/MobileSquadHandoffCard.tsx`',
        '- **待接力事项**：移动端验收复测',
        '- **约束与边界**：仅改当前分支',
        '- **验收标准**：pnpm build:mobile-web 通过'
      ].join('\n')
    )
    const result = withoutHandoffBlock([message])
    expect(result.handoffPayload?.goal).toBe('验证交接卡片')
    expect(result.handoffPayload?.changedFiles).toEqual([
      'mobile/src/bots/MobileSquadHandoffCard.tsx'
    ])
    expect(result.shown).toEqual([])
  })

  it('leaves ordinary or incomplete assistant replies untouched', () => {
    const message = assistantMessage('m3', '- 目标：只写了部分字段\n- 已完成：暂无')
    const result = withoutHandoffBlock([message])
    expect(result.handoffPayload).toBeNull()
    expect(result.shown).toEqual([message])
  })
})
