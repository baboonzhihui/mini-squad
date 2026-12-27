import { expect, it } from 'vitest'
import { sumBotUsage } from './bot-group-usage'

const tokens = (fresh: number, read: number, write: number | null, calls = 1) => ({
  calls,
  freshInputTokens: fresh,
  cacheReadTokens: read,
  cacheWriteTokens: write,
  outputTokens: 1
})

it('takes the cache share from the sums, and tells no numbers from zero', () => {
  // 90% of a small chat and 10% of a large one are not 50% together.
  const sum = sumBotUsage([tokens(10, 90, null), null, tokens(800, 100, 100)])
  expect(sum).toMatchObject({ calls: 2, inputTokens: 1_100, cacheWriteTokens: 100 })
  expect(sum?.cacheReadShare).toBeCloseTo(190 / 1_100)
  expect(sumBotUsage([tokens(0, 0, null, 0)])?.cacheReadShare).toBeNull()
  expect(sumBotUsage([null, null])).toBeNull()
  // An idle bot beside one whose engine doesn't report cache writes leaves them unknown.
  expect(sumBotUsage([tokens(0, 0, 0, 0), tokens(5, 5, null)])?.cacheWriteTokens).toBeNull()
})
