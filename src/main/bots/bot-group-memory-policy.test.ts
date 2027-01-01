import { expect, it } from 'vitest'
import { normalizeGroupMemoryReserveGb } from '../../shared/bots-global-settings'
import { nextGroupWithMemory } from './bot-group-memory-policy'

const input = {
  waiting: [
    { groupId: 'later', sequence: 20 },
    { groupId: 'first', sequence: 10 }
  ],
  active: new Set(['busy']),
  admittedAt: new Map<string, number>(),
  availableMemory: 5 * 1024 ** 3,
  reserveGb: 3,
  now: 100_000
}

it('admits the oldest group only when it can retain the reserve or nothing else can run', () => {
  expect(nextGroupWithMemory(input)).toBe('first')
  expect(nextGroupWithMemory({ ...input, availableMemory: 4 * 1024 ** 3 })).toBeUndefined()
  expect(nextGroupWithMemory({ ...input, admittedAt: new Map([['busy', 99_000]]) })).toBeUndefined()
  expect(
    nextGroupWithMemory({ ...input, active: new Set(), reserveGb: 64, availableMemory: 0 })
  ).toBe('first')
  expect(
    nextGroupWithMemory({ ...input, admittedAt: new Map([['later', 99_000]]), availableMemory: 0 })
  ).toBe('later')
})

it('normalizes invalid and out-of-range reserves', () => {
  expect([undefined, Number.NaN, '10', -3, 7.6, 128].map(normalizeGroupMemoryReserveGb)).toEqual([
    3, 3, 3, 1, 8, 64
  ])
})

it('lets the oldest room proceed when all active rooms are waiting for their own next member', () => {
  const active = new Set(['first', 'later'])
  expect(nextGroupWithMemory({ ...input, availableMemory: 0, active })).toBe('first')
  expect(nextGroupWithMemory({ ...input, availableMemory: 0, active: new Set(['first']) })).toBe(
    'first'
  )
  expect(
    nextGroupWithMemory({
      ...input,
      waiting: [input.waiting[0]!],
      availableMemory: 0,
      active,
      admittedAt: new Map([['first', 99_000]])
    })
  ).toBeUndefined()
})
