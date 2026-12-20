// @vitest-environment happy-dom

import { renderHook } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import type {
  AiVaultAgent,
  AiVaultSession
} from '../../../../../../shared/ai-vault/contracts/ai-vault-types'
import { useAiVaultPanelSessions, type AiVaultPanelListMode } from './ai-vault-session-filters'

function session(id: string, agent: AiVaultAgent, messageCount: number): AiVaultSession {
  return {
    id,
    executionHostId: 'local',
    agent,
    sessionId: id,
    title: '',
    cwd: '/repo',
    branch: null,
    model: null,
    filePath: `/sessions/${id}`,
    codexHome: null,
    createdAt: null,
    updatedAt: null,
    modifiedAt: '2026-12-01T00:00:00.000Z',
    messageCount,
    totalTokens: 0,
    previewMessages: [],
    queuedMessageCount: 0,
    subagentTranscriptCount: 0,
    resumeCommand: '',
    subagent: null
  }
}

// An older index can report no turns for a conversation whose preview shows one.
const previewOnly: AiVaultSession = {
  ...session('preview-only', 'claude', 0),
  previewMessages: [{ role: 'user', text: 'hi', timestamp: null }]
}

// A 'Not saved' row whose queued prompt can still be recovered.
const recoverable: AiVaultSession = {
  ...session('recoverable', 'claude', 0),
  queuedMessageCount: 1
}

// The blank session OpenCode 2 saves on /clear (#54545), and an empty row of another agent.
const sessions = [
  session('conversation', 'opencode2', 4),
  session('cleared', 'opencode2', 0),
  session('claude-empty', 'claude', 0),
  previewOnly,
  recoverable
]

const textEvidence = { snippet: 'hi', role: 'user' as const, timestamp: null }

function listedIds(
  rows: readonly AiVaultSession[],
  mode: AiVaultPanelListMode,
  alwaysHideEmptySessions: boolean,
  searchHits?: ReadonlyMap<string, { evidence: typeof textEvidence | null }>,
  showExternalSessions?: boolean
): string[] {
  const { result } = renderHook(() =>
    useAiVaultPanelSessions(rows, mode, 'agent', {
      query: '',
      agents: ['opencode2', 'claude'],
      scope: 'all',
      sort: 'updated',
      activeWorktreePaths: [],
      hideEmptySessions: false,
      showExternalSessions,
      alwaysHideEmptySessions,
      searchHits
    })
  )
  return result.current.filteredSessions.map((row) => row.id)
}

describe('useAiVaultPanelSessions alwaysHideEmptySessions', () => {
  it('drops only truly empty rows and empty hits without a text match, leaving the sidebar unchanged', () => {
    expect(listedIds(sessions, 'browse', true)).toEqual([
      'conversation',
      'preview-only',
      'recoverable'
    ])

    const hitRows = sessions.filter((row) => row !== recoverable)
    const hits = new Map<string, { evidence: typeof textEvidence | null }>(
      hitRows.map((row) => [row.id, { evidence: null }])
    )
    hits.set('claude-empty', { evidence: textEvidence })
    expect(listedIds(hitRows, 'search-hits', true, hits)).toEqual([
      'conversation',
      'claude-empty',
      'preview-only'
    ])

    const allIds = sessions.map((row) => row.id)
    expect(listedIds(sessions, 'browse', false)).toEqual(allIds)
    expect(listedIds(sessions, 'search-hits', false, hits)).toEqual(allIds)
  })
})

describe('useAiVaultPanelSessions showExternalSessions', () => {
  it('hides sessions without structuredSession when false across browse and search modes', () => {
    const owned: AiVaultSession = {
      ...session('squad-owned', 'claude', 2),
      structuredSession: { sessionId: 'squad-session-1', workspaceId: 'ws-1' }
    }
    const external = session('external-cli', 'claude', 3)
    const mixed = [owned, external]
    const hits = new Map<string, { evidence: typeof textEvidence | null }>([
      [owned.id, { evidence: textEvidence }],
      [external.id, { evidence: textEvidence }]
    ])

    expect(listedIds(mixed, 'browse', false, undefined, false)).toEqual(['squad-owned'])
    expect(listedIds(mixed, 'search-titles', false, undefined, false)).toEqual(['squad-owned'])
    expect(listedIds(mixed, 'search-hits', false, hits, false)).toEqual(['squad-owned'])

    expect(listedIds(mixed, 'browse', false, undefined, true)).toEqual([
      'squad-owned',
      'external-cli'
    ])
    expect(listedIds(mixed, 'search-titles', false, undefined, true)).toEqual([
      'squad-owned',
      'external-cli'
    ])
    expect(listedIds(mixed, 'search-hits', false, hits, true)).toEqual([
      'squad-owned',
      'external-cli'
    ])
  })
})
