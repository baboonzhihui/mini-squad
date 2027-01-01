import { describe, expect, it } from 'vitest'
import { botItemAskPartAnswered, botItemAskState } from './bot-item-ask-state'
import type { BotItemEvent } from './bot-items'

function event(
  id: number,
  kind: BotItemEvent['kind'],
  data: Record<string, unknown>
): BotItemEvent {
  const actor = data.owner
    ? ({ kind: 'owner' } as const)
    : ({ kind: 'bot', botId: 'b', chatId: 'c' } as const)
  return { id: `e${id}`, kind, actor, data, at: id }
}

const ask = (id: number, ...prompts: string[]) =>
  event(id, 'commented', {
    text: prompts.join('\n'),
    ask: { questions: prompts.map((prompt) => ({ prompt, options: [{ label: 'Yes' }] })) }
  })
const reply = (id: number, text: string) => event(id, 'commented', { owner: true, text })
const move = (id: number, from: string, to: string, cause?: string) =>
  event(id, 'status', { from, to, ...(cause ? { cause } : {}) })

const working = { status: 'working' as const, question: null }

describe('botItemAskState', () => {
  const merge = ask(1, 'Merge?')

  it('never calls an ask answered without a read that shows it', () => {
    expect(botItemAskState(null, 'e1')).toBe('waiting')
    expect(botItemAskState({ item: working, events: [reply(9, 'Yes')] }, 'e1')).toBe('waiting')
  })

  it('keeps a partly answered ask waiting', () => {
    const events = [ask(1, 'Merge?', 'Push?'), reply(2, 'Merge? → Yes')]
    expect(botItemAskState({ item: working, events }, 'e1')).toBe('waiting')
  })

  it('counts what was answered when the rest were sent skipped', () => {
    const sent = event(2, 'commented', {
      owner: true,
      text: 'Push? → Yes',
      answers: 'e1',
      skipped: ['Merge?']
    })
    const read = {
      item: working,
      events: [ask(1, 'Merge?', 'Push?'), sent, move(3, 'needs_you', 'working', 'answer')]
    }
    expect(botItemAskState(read, 'e1')).toBe('answered')
    expect(botItemAskPartAnswered(read, 'e1')).toEqual({ count: 1, total: 2 })
  })

  it('tells an answered ask from one replaced or dropped', () => {
    const answered = [merge, reply(2, 'Yes'), move(3, 'needs_you', 'working', 'answer')]
    expect(botItemAskState({ item: working, events: answered }, 'e1')).toBe('answered')
    const replaced = [merge, ask(2, 'Push?')]
    expect(botItemAskState({ item: working, events: replaced }, 'e1')).toBe('ended')
    const dropped = [merge, move(2, 'needs_you', 'working')]
    expect(botItemAskState({ item: working, events: dropped }, 'e1')).toBe('ended')
  })

  it('reads a prose ask by the move that ended it, not a later one', () => {
    const events = [
      event(1, 'commented', { text: 'Merge?' }),
      move(2, 'needs_you', 'working', 'answer'),
      move(3, 'working', 'needs_you'),
      move(4, 'needs_you', 'working')
    ]
    expect(botItemAskState({ item: working, events }, 'e1')).toBe('answered')
    expect(botItemAskState({ item: working, events }, undefined)).toBe('ended')
  })

  it('says done and canceled by the item', () => {
    const done = { status: 'done' as const, question: null }
    expect(botItemAskState({ item: done, events: [] }, 'e1')).toBe('done')
  })
})
