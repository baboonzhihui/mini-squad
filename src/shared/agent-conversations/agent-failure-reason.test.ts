import { describe, expect, it } from 'vitest'
import {
  describeAgentFailure,
  GENERIC_FAILURE_REASON,
  GENERIC_NOT_STARTED_REASON
} from './agent-failure-reason'
import { describeBotTurnRejection } from '../bots/bot-turn-rejection-reason'

const FAKE_EMAIL = 'fake-owner@example.test'
const FAKE_SECRET = 'sk-FAKE-SECRET-KEY-987654'
const FAKE_RAW = `Error: Upstream explosion trace at /srv/secret/handler.ts:42 ${'x'.repeat(200)}`
const NOW = Date.parse('2027-01-01T10:00:00.000Z')
const RESETS_AT = Date.parse('2027-01-01T16:53:00.000Z')
const CONTINUE_AT = Date.parse('2027-01-01T16:55:00.000Z')

describe('agent failure reason safety boundaries', () => {
  it('strips detail, retry cause, limitedAccount and failedMcpServer while preserving usage-limit times', () => {
    const result = describeAgentFailure({
      agent: 'claude',
      turnItemId: 'turn-1',
      now: NOW,
      locale: 'en-US',
      failure: {
        kind: 'usageLimitReached',
        usageLimit: { window: 'session', resetsAt: RESETS_AT },
        detail: { audience: 'person', text: `${FAKE_EMAIL} ${FAKE_SECRET} ${FAKE_RAW}` },
        limitedAccount: FAKE_EMAIL,
        failedMcpServer: FAKE_SECRET,
        retry: {
          error: `rate_limit ${FAKE_SECRET}`,
          cause: `${FAKE_EMAIL} ${FAKE_RAW}`,
          attempt: 1,
          maxRetries: 3
        }
      },
      usageLimitContinue: {
        turnItemId: 'turn-1',
        state: 'scheduled',
        resetsAt: RESETS_AT,
        continueAt: CONTINUE_AT
      }
    })

    expect(result.resumesAt).toBe(new Date(CONTINUE_AT).toISOString())
    expect(result.resetsAt).toBeUndefined()
    expect(result.reason).toContain('session limit')
    expect(result.reason).toContain('Resumes automatically')
    expect(result.reason).not.toContain(FAKE_EMAIL)
    expect(result.reason).not.toContain(FAKE_SECRET)
    expect(result.reason).not.toContain('Upstream explosion')
  })

  it('does not attach a different turn usageLimitContinue and falls back to the turn own reset time', () => {
    const result = describeAgentFailure({
      agent: 'codex',
      turnItemId: 'turn-old',
      now: NOW,
      locale: 'en-US',
      failure: {
        kind: 'usageLimitReached',
        usageLimit: { window: 'weekly', resetsAt: RESETS_AT },
        detail: { audience: 'person', text: FAKE_RAW }
      },
      usageLimitContinue: {
        turnItemId: 'turn-newer',
        state: 'scheduled',
        resetsAt: CONTINUE_AT,
        continueAt: CONTINUE_AT
      }
    })

    expect(result.resumesAt).toBeUndefined()
    expect(result.resetsAt).toBe(new Date(RESETS_AT).toISOString())
    expect(result.reason).not.toContain(FAKE_RAW)
  })

  it('strips free text from providerRetrying and providerResponseFailed facts', () => {
    const retrying = describeAgentFailure({
      agent: 'claude',
      failure: {
        kind: 'providerRetrying',
        detail: { audience: 'person', text: `${FAKE_EMAIL} ${FAKE_SECRET}` },
        retry: { error: `bad ${FAKE_SECRET}`, cause: FAKE_RAW, attempt: 2, maxRetries: 5 }
      }
    })
    expect(retrying.reason).not.toContain(FAKE_EMAIL)
    expect(retrying.reason).not.toContain(FAKE_SECRET)
    expect(retrying.reason).not.toContain('Upstream explosion')

    const failed = describeAgentFailure({
      agent: 'claude',
      failure: {
        kind: 'providerResponseFailed',
        detail: { audience: 'person', text: `${FAKE_EMAIL} ${FAKE_SECRET} ${FAKE_RAW}` }
      }
    })
    expect(failed.reason).not.toContain(FAKE_EMAIL)
    expect(failed.reason).not.toContain(FAKE_SECRET)
    expect(failed.reason).not.toContain('Upstream explosion')
  })

  it('returns generic sentences for missing facts and drops free text from bot rejections', () => {
    expect(describeAgentFailure({ failure: undefined })).toEqual({
      reason: GENERIC_FAILURE_REASON
    })
    expect(describeAgentFailure({ failure: { kind: 'unknownFutureKind' } })).toEqual({
      reason: GENERIC_FAILURE_REASON
    })
    expect(describeBotTurnRejection(undefined)).toEqual({ reason: GENERIC_NOT_STARTED_REASON })

    const remote = describeBotTurnRejection({
      code: 'groupRemoteUnreachableRetry',
      params: { host: FAKE_EMAIL, detail: `${FAKE_SECRET} ${FAKE_RAW}` }
    })
    expect(remote.reason).not.toContain(FAKE_EMAIL)
    expect(remote.reason).not.toContain(FAKE_SECRET)
    expect(remote.reason).not.toContain('Upstream explosion')

    const paused = describeBotTurnRejection({ code: 'groupBotPaused' })
    expect(paused.reason).toBe('Paused, stopped.')

    const pausedNotStarted = describeBotTurnRejection({ code: 'groupBotPausedNotStarted' })
    expect(pausedNotStarted.reason).toBe(
      'Paused, so it didn’t start. Resume it, then mention it again.'
    )

    const unavailable = describeBotTurnRejection({
      code: 'groupMentionUnavailable',
      params: { mention: '@secret-bot', members: '@private-member' }
    })
    expect(unavailable.reason).not.toContain('secret-bot')
    expect(unavailable.reason).not.toContain('private-member')

    const ambiguous = describeBotTurnRejection({
      code: 'groupMentionAmbiguous',
      params: { mention: '@secret-bot', members: '@private-a @private-b' }
    })
    expect(ambiguous.reason).not.toContain('secret-bot')
    expect(ambiguous.reason).not.toContain('private-a')
  })

  it('falls back to the turn own reset time when the live auto-continue already expired', () => {
    const expiredNow = CONTINUE_AT + 60 * 60_000
    const result = describeAgentFailure({
      agent: 'claude',
      turnItemId: 'turn-1',
      now: expiredNow,
      locale: 'en-US',
      failure: {
        kind: 'usageLimitReached',
        usageLimit: { window: 'session', resetsAt: RESETS_AT }
      },
      usageLimitContinue: {
        turnItemId: 'turn-1',
        state: 'scheduled',
        resetsAt: RESETS_AT,
        continueAt: CONTINUE_AT
      }
    })

    expect(result.resumesAt).toBeUndefined()
    expect(result.resetsAt).toBe(new Date(RESETS_AT).toISOString())
  })
})
