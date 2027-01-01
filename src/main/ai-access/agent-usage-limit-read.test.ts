import { describe, expect, it } from 'vitest'
import { ClaudeUsageLimits } from '../claude/structured/journal/claude-usage-limits'
import { CodexTurnFailures } from '../codex/structured/journal/codex-turn-failures'
import { AcpTurnFailures } from '../acp/timeline/acp-turn-failures'
import type { AcpDialect } from '../acp/acp-dialects/acp-dialect'
import type { AgentJournalRenderItem } from '../../shared/agent-session/journal/agent-session-journal-types'
import {
  describeAgentFailure,
  GENERIC_NOT_STARTED_REASON,
  isFailureStatusItem,
  lastErrorRowFailure,
  sanitizeSquadReadChatResult
} from '../../shared/agent-conversations/agent-failure-reason'
import { agentSessionFailureFact } from '../../shared/agent-session/failures/agent-session-failure'
import { agentSessionFailureWords } from '../../shared/agent-session/failures/agent-session-failure-words'

const NOW = Date.parse('2027-01-01T10:00:00.000Z')
const RESET_MS = Date.parse('2027-01-01T16:53:00.000Z')
const FAKE_EMAIL = 'fake-owner@example.test'

function renderItem(
  itemId: string,
  body: AgentJournalRenderItem['body'],
  turnItemId = 'turn-limit'
): AgentJournalRenderItem {
  return {
    itemId,
    sequence: 1,
    revision: 1,
    observedAt: NOW,
    body,
    turnScope: { kind: 'turn', turnItemId }
  }
}

describe('real provider usage-limit rows flow into group and direct squad_read', () => {
  it('handles ClaudeUsageLimits warning row and skips providerRetrying warnings', () => {
    const limits = new ClaudeUsageLimits()
    limits.observe(
      {
        type: 'rate_limit_event',
        rate_limit_info: {
          status: 'rejected',
          rateLimitType: 'five_hour',
          resetsAt: RESET_MS / 1000
        }
      },
      NOW
    )
    const row = limits.result(
      {
        type: 'result',
        api_error_status: 429,
        result: `limit hit for ${FAKE_EMAIL}`
      },
      NOW,
      true,
      { cause: 'quota' }
    )
    expect(row?.tone).toBe('warning')
    const items = [
      renderItem('i1', row!),
      renderItem('i2', {
        kind: 'status',
        tone: 'warning',
        ...agentSessionFailureWords(
          agentSessionFailureFact('providerRetrying', { retry: { attempt: 1 } }),
          { agentName: 'Claude', surface: 'row' }
        )
      })
    ]

    const picked = lastErrorRowFailure(items)
    expect(picked).not.toBeNull()
    const desc = describeAgentFailure({
      failure: picked?.failure,
      agent: 'claude',
      turnItemId: picked?.turnItemId,
      now: NOW,
      locale: 'en-US'
    })
    expect(desc.resetsAt).toBe(new Date(RESET_MS).toISOString())
    expect(desc.reason).toContain('session limit')
    expect(desc.reason).not.toContain(FAKE_EMAIL)

    // Direct chat path: failureNotices spliced into entries without touching orca agent read entries.
    const chat = sanitizeSquadReadChatResult({
      source: 'chat',
      entries: [{ kind: 'message', role: 'user', text: 'hi' }],
      failureNotices: [{ atIndex: 1, ...desc }]
    })
    expect(chat).toEqual({
      source: 'chat',
      entries: [
        { kind: 'message', role: 'user', text: 'hi' },
        { kind: 'error', text: desc.reason, reason: desc.reason, resetsAt: desc.resetsAt }
      ]
    })
  })

  it('handles CodexTurnFailures warning row', () => {
    const captured: { body: AgentJournalRenderItem['body'] | null } = { body: null }
    const failures = new CodexTurnFailures({
      activeTurn: () => 't1',
      append: (_threadId, _payload, frame) => {
        captured.body = frame.body
        return { accepted: true, duplicate: false }
      }
    })
    failures.observe('notification:account/rateLimits/updated', {
      rateLimits: {
        limitId: 'codex',
        primary: { usedPercent: 100, windowDurationMins: 300, resetsAt: RESET_MS / 1000 }
      }
    })
    failures.appendTerminal(
      'notification:turn/completed',
      { turnId: 't1' },
      {
        turnId: 't1',
        willRetry: false,
        error: {
          codexErrorInfo: 'usageLimitExceeded',
          message: `Usage limit reached for ${FAKE_EMAIL}`
        }
      },
      'thread-1'
    )
    const body = captured.body
    if (body?.kind !== 'status') {
      throw new Error('Expected status body')
    }
    expect(body.tone).toBe('warning')
    const item = renderItem('c1', body)
    expect(isFailureStatusItem(item)).toBe(true)
    const picked = lastErrorRowFailure([item])
    const desc = describeAgentFailure({
      failure: picked?.failure,
      agent: 'codex',
      turnItemId: picked?.turnItemId,
      now: NOW,
      locale: 'en-US'
    })
    expect(desc.resetsAt).toBe(new Date(RESET_MS).toISOString())
    expect(desc.reason).toContain('session limit')
    expect(desc.reason).not.toContain(FAKE_EMAIL)
  })

  it('handles AcpTurnFailures warning row', () => {
    const dialect = {} as AcpDialect
    const failures = new AcpTurnFailures('s1', dialect, 'Gemini', () => 't1')
    const events = failures.row('t1', {
      stopReason: 'rate_limit',
      failureDetail: `Quota exceeded for ${FAKE_EMAIL}`,
      usageLimit: { window: 'session', resetsAt: RESET_MS }
    })
    const event = events[0]
    expect(event?.type).toBe('item.update')
    if (event?.type !== 'item.update') {
      throw new Error('Expected item.update')
    }
    expect(event.body.kind).toBe('status')
    if (event.body.kind === 'status') {
      expect(event.body.tone).toBe('warning')
    }
    const item = renderItem('a1', event.body)
    expect(isFailureStatusItem(item)).toBe(true)
    const picked = lastErrorRowFailure([item])
    const desc = describeAgentFailure({
      failure: picked?.failure,
      agent: 'gemini',
      turnItemId: picked?.turnItemId,
      now: NOW,
      locale: 'en-US'
    })
    expect(desc.resetsAt).toBe(new Date(RESET_MS).toISOString())
    expect(desc.reason).toContain('session limit')
    expect(desc.reason).not.toContain(FAKE_EMAIL)
  })

  it('describes rejected submissions using the rejection surface without leaking raw detail', () => {
    const desc = describeAgentFailure({
      agent: 'claude',
      surface: 'rejection',
      failure: {
        kind: 'providerExited',
        detail: { audience: 'person', text: `raw crash for ${FAKE_EMAIL}` }
      }
    })
    expect(desc.reason).not.toContain(FAKE_EMAIL)
    expect(desc.reason).toContain('stopped before this message was sent')
    expect(describeAgentFailure({ failure: undefined, surface: 'rejection' })).toEqual({
      reason: GENERIC_NOT_STARTED_REASON
    })
  })

  it('ignores sessionBackendChanged and sessionNotRestored warning rows after a real error row', () => {
    const errorItem = renderItem('e1', {
      kind: 'status',
      tone: 'error',
      ...agentSessionFailureWords(agentSessionFailureFact('providerResponseFailed'), {
        agentName: 'Antigravity',
        surface: 'row'
      })
    })
    const switchedItem = renderItem('w1', {
      kind: 'status',
      tone: 'warning',
      ...agentSessionFailureWords(agentSessionFailureFact('sessionBackendChanged'), {
        agentName: 'Antigravity',
        surface: 'row'
      })
    })
    const notRestoredItem = renderItem('w2', {
      kind: 'status',
      tone: 'warning',
      ...agentSessionFailureWords(agentSessionFailureFact('sessionNotRestored'), {
        agentName: 'Antigravity',
        surface: 'row'
      })
    })

    expect(isFailureStatusItem(switchedItem)).toBe(false)
    expect(isFailureStatusItem(notRestoredItem)).toBe(false)
    const picked = lastErrorRowFailure([errorItem, switchedItem, notRestoredItem])
    expect(picked?.failure).toMatchObject({ kind: 'providerResponseFailed' })
  })
})
