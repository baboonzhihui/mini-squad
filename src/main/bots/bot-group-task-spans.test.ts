import { expect, it } from 'vitest'
import { spansDuration, taskOfCall, taskSpans, type RanTurn } from './bot-group-task-spans'

const turn = (
  startedAt: number,
  completedAt: number | null,
  taskId: string | null,
  joined: RanTurn['joined'] = []
): RanTurn => ({ startedAt, completedAt, taskId, joined })
const own = (at: number) => ({ at, threadAt: 0 })

it('gives a call to the turn it ran in, and to no task when that says nothing', () => {
  const spans = taskSpans([
    turn(10_500, 20_000, 'a'),
    // Typed straight into the member's chat, not sent in the group.
    turn(30_000, 40_000, null),
    // Took in another task's message at 60 s.
    turn(50_000, 70_000, 'b', [
      { at: 55_000, taskId: 'b' },
      { at: 60_000, taskId: 'c' }
    ]),
    // Its end was never seen; the next turn's start is one.
    turn(80_000, null, 'c'),
    turn(90_000, null, 'd')
  ])
  expect(taskOfCall(spans, own(15_000))).toBe('a')
  // Recorded to the second, a call at 10.7 s says 10.
  expect(taskOfCall(spans, own(10_000))).toBe('a')
  expect(taskOfCall(spans, own(9_000))).toBeNull()
  expect(taskOfCall(spans, own(25_000))).toBeNull()
  expect(taskOfCall(spans, own(35_000))).toBeNull()
  expect(taskOfCall(spans, own(58_000))).toBe('b')
  expect(taskOfCall(spans, own(65_000))).toBeNull()
  expect(taskOfCall(spans, own(89_000))).toBe('c')
  expect(taskOfCall(spans, own(500_000))).toBe('d')
})

it("keeps a subagent on the task that started it, unless another task's turn is running", () => {
  const spans = taskSpans([turn(10_000, 20_000, 'a'), turn(50_000, 60_000, 'b')])
  const sub = (at: number) => ({ at, threadAt: 15_000, subagent: true as const })
  expect(taskOfCall(spans, sub(18_000))).toBe('a')
  expect(taskOfCall(spans, sub(30_000))).toBe('a')
  expect(taskOfCall(spans, sub(55_000))).toBeNull()
})

it('counts bots working at once as one stretch of time, inside the window', () => {
  const span = (from: number, to: number) => ({ from, to, taskId: 'a' })
  const spans = [span(0, 10), span(5, 20), span(30, 40), span(32, 35), span(90, Infinity)]
  expect(spansDuration(spans, { since: 4, until: 100 })).toBe(16 + 10 + 10)
})
