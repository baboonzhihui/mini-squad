import { describe, expect, it } from 'vitest'
import { ALL_TUI_AGENTS } from '../agent-launch/catalog/tui-agent-display-names'
import { AI_PROVIDERS } from './ai-provider-catalog'
import {
  installAiProviderUpdate,
  isUsageProviderInstalled,
  reviewAiProvidersUpdate,
  uninstallAiProviderUpdate
} from './ai-provider-installation'

describe('AI provider installation', () => {
  it('gives every agent exactly one provider', () => {
    expect(AI_PROVIDERS.flatMap((provider) => provider.agents).toSorted()).toEqual(
      ALL_TUI_AGENTS.toSorted()
    )
  })

  it('keeps what an old profile uses, and sorts each provider only once', () => {
    const old = { defaultTuiAgent: 'claude' as const, disabledTuiAgents: ['opencode' as const] }
    const reviewed = { ...old, ...reviewAiProvidersUpdate(old, new Set(['claude', 'opencode2'])) }

    expect(isUsageProviderInstalled('claude', reviewed.disabledTuiAgents)).toBe(true)
    expect(isUsageProviderInstalled('opencode-go', reviewed.disabledTuiAgents)).toBe(true)
    expect(isUsageProviderInstalled('codex', reviewed.disabledTuiAgents)).toBe(false)
    expect(reviewed.disabledTuiAgents).toContain('opencode')
    expect(reviewed.defaultTuiAgent).toBe('claude')

    const installed = { ...reviewed, ...installAiProviderUpdate(reviewed, 'codex') }
    expect(reviewAiProvidersUpdate(installed, new Set())).toEqual({})
    expect(isUsageProviderInstalled('codex', installed.disabledTuiAgents)).toBe(true)
  })

  it('brings a provider back as it was, its hidden agent still hidden', () => {
    const before = {
      defaultTuiAgent: 'claude' as const,
      disabledTuiAgents: ['claude-agent-teams' as const]
    }
    const uninstalled = { ...before, ...uninstallAiProviderUpdate(before, 'claude') }
    expect(uninstalled.defaultTuiAgent).toBeNull()
    expect(uninstalled.disabledTuiAgents).toEqual(['claude-agent-teams', 'claude'])
    expect(installAiProviderUpdate(uninstalled, 'claude')).toEqual({
      disabledTuiAgents: ['claude-agent-teams'],
      aiProviderHiddenAgents: []
    })
  })
})
