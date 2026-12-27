import { describe, expect, it } from 'vitest'
import { readSquadArbitration } from './squad-arbitration'

const block = (value: unknown, fence = 'squad-arbitration') =>
  `\`\`\`${fence}\n${JSON.stringify(value)}\n\`\`\``

describe('readSquadArbitration', () => {
  it('reads one decision and nothing else the reply carries', () => {
    const read = readSquadArbitration(
      [
        block({ operations: [{ op: 'delete', botId: 'QA' }], actionId: 'a' }, 'squad-bot'),
        block({ remember: ['Always let them go on'] }, 'squad-memory'),
        block({ decision: 'escalate', reason: '需要你定\n先停下' })
      ].join('\n')
    )
    expect(read).toEqual({
      status: 'ok',
      value: { decision: 'escalate', reason: '需要你定 先停下' }
    })
  })

  it.each([
    ['no block', '可以继续。'],
    ['an unknown decision', block({ decision: 'delete-bot', reason: 'x' })],
    ['a field it has no use for', block({ decision: 'continue', reason: 'x', run: 'rm -rf .' })],
    ['a redirect to no one', block({ decision: 'redirect', message: 'x', reason: 'x' })],
    [
      'a redirect past its length',
      block({ decision: 'redirect', member: 'QA', message: 'x'.repeat(601), reason: 'x' })
    ],
    ['no reason', block({ decision: 'continue', reason: ' ' })],
    [
      'two decisions, such as one quoted from a bot',
      [
        block({ decision: 'continue', reason: 'x' }),
        block({ decision: 'escalate', reason: 'x' })
      ].join('\n')
    ],
    ['a block cut off', '```squad-arbitration\n{"decision":"continue","reason":"x"}']
  ])('refuses %s', (_name, reply) => {
    expect(readSquadArbitration(reply).status).not.toBe('ok')
  })
})
