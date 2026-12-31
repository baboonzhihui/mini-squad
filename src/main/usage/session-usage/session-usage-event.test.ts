import { expect, it } from 'vitest'
import { sessionUsageCalls, type SessionUsageEvent } from './session-usage-event'

const MINUTE = 60_000
const event = (
  at: number,
  fresh: number,
  read: number,
  more: Partial<SessionUsageEvent> = {}
): SessionUsageEvent => ({
  key: `${more.thread ?? 'chat'}:${at}`,
  thread: 'chat',
  at,
  model: 'pro',
  freshInputTokens: fresh,
  cacheReadTokens: read,
  cacheWriteTokens: null,
  outputTokens: 1,
  ...more
})
const callsOf = (events: SessionUsageEvent[], since = 0) => {
  const [result] = sessionUsageCalls(['chat'], new Map([['chat', events]]), {
    since,
    until: Number.MAX_SAFE_INTEGER
  })
  return result && 'calls' in result ? result.calls : []
}

it('names the calls that sent their conversation again, and why', () => {
  const calls = callsOf([
    event(1 * MINUTE, 30_000, 0),
    event(2 * MINUTE, 1_000, 30_000),
    event(3 * MINUTE, 32_000, 0, { model: 'flash' }),
    event(4 * MINUTE, 17_000, 16_000, { model: 'flash' }),
    event(14 * MINUTE, 34_000, 0, { model: 'flash' }),
    event(15 * MINUTE, 25_000, 0, { model: 'flash' }),
    // Exactly half from the cache, and exactly 20k: neither is a miss.
    event(16 * MINUTE, 20_000, 20_000, { model: 'flash' }),
    event(17 * MINUTE, 20_000, 0, { model: 'flash' })
  ])
  expect(calls.map(({ first, miss }) => (first ? 'first' : (miss?.reason ?? null)))).toEqual([
    'first',
    null,
    'model-changed',
    'unknown',
    'idle',
    'context-cut',
    null,
    null
  ])
  expect(calls[2]?.miss).toEqual({
    reason: 'model-changed',
    gapMs: MINUTE,
    previousModel: 'pro'
  })
})

it('uses the cache lifetime the engine gave, kept through calls that only read', () => {
  const hour = { cacheLifetimeMs: 60 * MINUTE }
  const calls = callsOf([
    event(0, 30_000, 0, hour),
    event(1 * MINUTE, 100, 30_000),
    event(40 * MINUTE, 31_000, 0),
    event(101 * MINUTE, 32_000, 0)
  ])
  expect(calls.map(({ miss }) => miss?.reason)).toEqual([undefined, undefined, 'unknown', 'idle'])
})

it('weighs each conversation on its own, with what came before the window', () => {
  const calls = callsOf(
    [
      event(1 * MINUTE, 30_000, 0),
      event(2 * MINUTE, 1_000, 30_000, { thread: 'helper' }),
      event(3 * MINUTE, 32_000, 0)
    ],
    2 * MINUTE
  )
  expect(calls).toHaveLength(2)
  expect(calls.find((call) => call.subagent)).toMatchObject({ first: true, threadAt: 2 * MINUTE })
  expect(calls.find((call) => !call.subagent)?.miss).toMatchObject({ gapMs: 2 * MINUTE })
})

it('says nothing about misses for a model never seen reading a cache', () => {
  const calls = callsOf([event(1, 30_000, 0), event(2, 31_000, 0)])
  expect(calls.map(({ miss, cacheUntold }) => [miss, cacheUntold])).toEqual([
    [undefined, true],
    [undefined, true]
  ])
})
