import { describe, expect, it } from 'vitest'
import {
  BOT_GROUP_CLEANUP_DAY_MS as DAY,
  botGroupArchiveDaysRemaining,
  botGroupDeleteDaysRemaining,
  evaluateBotGroupCleanup,
  getDefaultBotGroupCleanupPolicy,
  normalizeBotGroupCleanupPolicy,
  type BotGroupCleanupInput
} from './bot-group-cleanup-policy'

const BASE_TIME = Date.UTC(2026, 0, 10)

function makeInput(overrides: Partial<BotGroupCleanupInput> = {}): BotGroupCleanupInput {
  return {
    now: BASE_TIME + 10 * DAY,
    policy: getDefaultBotGroupCleanupPolicy(),
    archivedAt: undefined,
    keepFromCleanup: false,
    lastActivityAt: BASE_TIME,
    archiveTimerResetAt: undefined,
    hasUnansweredQuestions: false,
    hasActiveMembers: false,
    ...overrides
  }
}

describe('evaluateBotGroupCleanup', () => {
  it('archives after autoArchive days and deletes only after autoDelete days past archivedAt', () => {
    const policy = getDefaultBotGroupCleanupPolicy()
    expect(evaluateBotGroupCleanup(makeInput({ now: BASE_TIME + 7 * DAY - 1, policy }))).toEqual({
      action: 'keep',
      reason: 'not-due'
    })
    expect(evaluateBotGroupCleanup(makeInput({ now: BASE_TIME + 7 * DAY, policy }))).toEqual({
      action: 'archive',
      baseAt: BASE_TIME,
      dueAt: BASE_TIME + 7 * DAY
    })
    const archivedAt = BASE_TIME + 30 * DAY
    expect(
      evaluateBotGroupCleanup(makeInput({ now: archivedAt + 7 * DAY - 1, policy, archivedAt }))
    ).toEqual({ action: 'keep', reason: 'not-due' })
    expect(
      evaluateBotGroupCleanup(makeInput({ now: archivedAt + 7 * DAY, policy, archivedAt }))
    ).toEqual({
      action: 'delete',
      baseAt: archivedAt,
      dueAt: archivedAt + 7 * DAY
    })
  })

  it('protects kept groups, unanswered questions, and active members from archiving and deletion', () => {
    for (const archivedAt of [undefined, BASE_TIME]) {
      const now = BASE_TIME + 30 * DAY
      expect(
        evaluateBotGroupCleanup(makeInput({ now, archivedAt, keepFromCleanup: true }))
      ).toEqual({ action: 'keep', reason: 'kept' })
      expect(
        evaluateBotGroupCleanup(makeInput({ now, archivedAt, hasUnansweredQuestions: true }))
      ).toEqual({ action: 'keep', reason: 'unanswered-questions' })
      expect(
        evaluateBotGroupCleanup(makeInput({ now, archivedAt, hasActiveMembers: true }))
      ).toEqual({ action: 'keep', reason: 'active-members' })
    }
  })

  it('keeps groups when activity, reset, archivedAt, or now timestamps are missing or invalid', () => {
    for (const bad of [undefined, null, 0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(evaluateBotGroupCleanup(makeInput({ lastActivityAt: bad }))).toEqual({
        action: 'keep',
        reason: 'unknown-activity'
      })
      expect(
        evaluateBotGroupCleanup(makeInput({ archivedAt: BASE_TIME, lastActivityAt: bad }))
      ).toEqual({ action: 'keep', reason: 'unknown-activity' })
    }
    for (const bad of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(evaluateBotGroupCleanup(makeInput({ archivedAt: bad }))).toEqual({
        action: 'keep',
        reason: 'unknown-archived-at'
      })
      expect(evaluateBotGroupCleanup(makeInput({ archiveTimerResetAt: bad }))).toEqual({
        action: 'keep',
        reason: 'unknown-activity'
      })
      expect(evaluateBotGroupCleanup(makeInput({ now: bad }))).toEqual({
        action: 'keep',
        reason: 'unknown-activity'
      })
    }
  })

  it('respects upgrade, restore, and unkeep timer resets and never skips straight to delete after long downtime', () => {
    const upgradeDay = BASE_TIME + 60 * DAY
    expect(
      evaluateBotGroupCleanup(
        makeInput({
          now: upgradeDay + 6 * DAY,
          lastActivityAt: BASE_TIME,
          archiveTimerResetAt: upgradeDay
        })
      )
    ).toEqual({ action: 'keep', reason: 'not-due' })
    expect(
      evaluateBotGroupCleanup(
        makeInput({
          now: upgradeDay + 7 * DAY,
          lastActivityAt: BASE_TIME,
          archiveTimerResetAt: upgradeDay
        })
      ).action
    ).toBe('archive')

    // Computer off for 90 days: first evaluation can only archive, never delete.
    const wakeDay = BASE_TIME + 90 * DAY
    expect(
      evaluateBotGroupCleanup(makeInput({ now: wakeDay, lastActivityAt: BASE_TIME })).action
    ).toBe('archive')
    // Archived on wakeDay: must wait a full autoDelete window even if lastActivityAt is ancient.
    expect(
      evaluateBotGroupCleanup(
        makeInput({ now: wakeDay + 6 * DAY, lastActivityAt: BASE_TIME, archivedAt: wakeDay })
      )
    ).toEqual({ action: 'keep', reason: 'not-due' })
    // Unkept while archived: timer resets from unkeep timestamp.
    const unkeepDay = wakeDay + 10 * DAY
    expect(
      evaluateBotGroupCleanup(
        makeInput({
          now: unkeepDay + 6 * DAY,
          lastActivityAt: BASE_TIME,
          archivedAt: wakeDay,
          archiveTimerResetAt: unkeepDay
        })
      )
    ).toEqual({ action: 'keep', reason: 'not-due' })
  })

  it('honors disabled toggles and computes remaining days for sidebar labels', () => {
    expect(
      evaluateBotGroupCleanup(
        makeInput({
          policy: {
            autoArchive: { enabled: false, afterDays: 7 },
            autoDelete: { enabled: true, afterDays: 7 }
          }
        })
      )
    ).toEqual({ action: 'keep', reason: 'disabled' })
    expect(
      evaluateBotGroupCleanup(
        makeInput({
          archivedAt: BASE_TIME,
          policy: {
            autoArchive: { enabled: true, afterDays: 7 },
            autoDelete: { enabled: false, afterDays: 7 }
          }
        })
      )
    ).toEqual({ action: 'keep', reason: 'disabled' })
    expect(botGroupArchiveDaysRemaining(makeInput({ now: BASE_TIME + 6 * DAY + 1 }))).toBe(1)
    expect(botGroupArchiveDaysRemaining(makeInput({ now: BASE_TIME + 8 * DAY }))).toBe(0)
    expect(botGroupArchiveDaysRemaining(makeInput({ keepFromCleanup: true }))).toBeNull()
    expect(
      botGroupDeleteDaysRemaining(makeInput({ archivedAt: BASE_TIME, now: BASE_TIME + 4 * DAY }))
    ).toBe(3)
    expect(
      normalizeBotGroupCleanupPolicy({ autoArchive: { enabled: false, afterDays: 0 } })
    ).toEqual({
      autoArchive: { enabled: false, afterDays: 1 },
      autoDelete: { enabled: true, afterDays: 7 }
    })
  })
})
