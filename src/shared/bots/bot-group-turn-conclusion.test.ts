import { describe, expect, it } from 'vitest'
import type { NativeChatBlock, NativeChatMessage } from '../native-chat/native-chat-types'
import { botGroupTurnConclusion } from './bot-group-turn-conclusion'

let at = 0
function row(role: NativeChatMessage['role'], ...blocks: NativeChatBlock[]): NativeChatMessage {
  at += 1
  return { id: `row-${at}`, role, blocks, timestamp: at, source: 'transcript' }
}
const say = (text: string, ...more: NativeChatBlock[]) =>
  row('assistant', { type: 'text', text }, ...more)
const think = () => row('reasoning', { type: 'text', text: 'thinking' })
const call: NativeChatBlock = { type: 'tool-call', name: 'Bash', input: {}, state: 'completed' }
const HANDOFF = [
  '- 目标：完成接口',
  '- 已完成：接口已写',
  '- 变更文件：src/price.js',
  '- 待接力事项：请验收',
  '- 约束：不改支付',
  '- 验收标准：用例通过'
].join('\n')

function shownText(messages: NativeChatMessage[]): string[] {
  return botGroupTurnConclusion(messages, 'turn').shown.map((message) =>
    message.blocks.map((block) => (block.type === 'text' ? block.text : block.type)).join('|')
  )
}

describe('botGroupTurnConclusion never drops what the group needs', () => {
  it('keeps the last reply alone, whether calls, thoughts or nothing split the notes before it', () => {
    expect(
      shownText([
        say('Reading the code', call),
        say('Waiting for types', call),
        say('Running lint'),
        think(),
        say('Waiting for results'),
        say('All checks pass')
      ])
    ).toEqual(['All checks pass'])
  })

  it('leaves the newest note of a turn that stopped mid-work, without its calls', () => {
    expect(shownText([say('Reading the code', call), say('Running lint', call)])).toEqual([
      'Running lint'
    ])
  })

  it('keeps the failure that ended a turn', () => {
    expect(
      shownText([
        say('Reading the code', call),
        row('system', { type: 'text', text: 'Model unavailable', tone: 'error' })
      ])
    ).toEqual(['Model unavailable'])
  })

  it('keeps a hand-off, an image and a report that later words or a quiet marker follow', () => {
    expect(shownText([say(HANDOFF), think(), say('Handed to QA')])).toEqual([
      HANDOFF,
      'Handed to QA'
    ])
    expect(
      shownText([say('Chart', { type: 'image-ref', path: 'chart.png' }), say('Done')])
    ).toEqual(['Chart|image-ref', 'Done'])
    expect(shownText([say('Report'), say('NO_REPLY')])).toEqual(['Report', 'NO_REPLY'])
  })
})
