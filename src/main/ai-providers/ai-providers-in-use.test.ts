import { afterEach, expect, it, vi } from 'vitest'
import { getDefaultSettings } from '../../shared/orca-profiles/constants'
import { isUsageProviderInstalled } from '../../shared/ai-providers/ai-provider-installation'
import type { GlobalSettings } from '../../shared/settings/global-settings-types'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { reviewAiProviders } from './ai-provider-service'

const signIns = vi.hoisted(() => ({ saved: new Map(), own: new Map() }))
vi.mock('./ai-provider-sign-ins', () => ({
  readSavedAiProviderSignIns: async () => signIns.saved,
  readOwnAiProviderSignIns: async () => signIns.own
}))

afterEach(() => {
  signIns.saved = new Map()
  signIns.own = new Map()
})

function profile(settings: Partial<GlobalSettings>, state: Record<string, unknown> = {}) {
  let current: GlobalSettings = { ...getDefaultSettings('/home/me'), ...settings }
  const store = {
    getSettings: () => current,
    getRepos: () => [],
    getAllWorktreeMeta: () => ({}),
    ...state
  }
  const runtime = {
    requireStore: () => store,
    getUsageRateLimits: () => ({}),
    updateClientAiProviders: async (
      compute: (settings: GlobalSettings) => Partial<GlobalSettings>
    ) => {
      current = { ...current, ...compute(current) }
    }
  }
  return {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: the review reads only these members.
    review: () => reviewAiProviders(runtime as unknown as OrcaRuntimeService),
    settings: () => current
  }
}

it('keeps every provider an old profile works with, and none of the rest', async () => {
  signIns.saved = new Map([['minimax-code', true]])
  // Grok's login couldn't be read, so it is kept.
  signIns.own = new Map<string, boolean | null>([
    ['copilot', false],
    ['grok', null]
  ])
  const old = profile(
    { defaultTuiAgent: null, agentCmdOverrides: { kimi: '/opt/kimi' } },
    {
      getBots: () => [{ id: 'b', name: 'B', agent: 'codex' }],
      listAutomations: () => [{ agentId: 'opencode2' }],
      getAllWorktreeMeta: () => ({ w: { createdWithAgent: 'cursor' } }),
      getWorkspaceSession: () => ({ tabs: { w: [{ launchAgent: 'claude' }] } })
    }
  )
  await old.review()
  const installed = (
    ['claude', 'codex', 'opencode-go', 'cursor', 'minimax', 'grok', 'kimi', 'copilot'] as const
  ).filter((usage) => isUsageProviderInstalled(usage, old.settings().disabledTuiAgents))
  expect(installed).toEqual(['claude', 'codex', 'opencode-go', 'cursor', 'minimax', 'grok', 'kimi'])
  expect(old.settings().agentCmdOverrides).toEqual({ kimi: '/opt/kimi' })
})

it('leaves a later uninstall alone when it runs again', async () => {
  const old = profile({ defaultTuiAgent: 'claude' })
  await old.review()
  const after = old.settings()
  signIns.own = new Map([['codex', true]])
  await old.review()
  expect(old.settings()).toBe(after)
})
