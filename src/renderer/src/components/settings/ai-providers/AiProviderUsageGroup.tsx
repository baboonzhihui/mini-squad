import { useEffect } from 'react'
import { StatsHostScope } from '@/components/stats/StatsHostScope'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { useAppStore } from '@/store/index'
import type { TuiAgent } from '../../../../../shared/agent-launch/catalog/tui-agent'
import type { AiProvider } from '../../../../../shared/ai-providers/ai-provider-catalog'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { getStatusBarToggles } from '../appearance/appearance-status-bar-search'
import { SettingsSwitchRow } from '../form-controls/SettingsFormControls'
import { useSettingsHostLabel } from '../host-scope/use-host-setting'
import { SettingsGroup } from '../section-layout/SettingsGroup'
import { aiProviderUsageTargetId } from './ai-provider-sub-page'

type TokenTracking = {
  enabled: boolean | null
  observe: () => () => void
  setEnabled: (enabled: boolean) => Promise<void>
}

const usageActions = () => useAppStore.getState()

/** Token tracking for the providers whose own session logs Squad reads. */
function useTokenTracking(provider: AiProvider): TokenTracking | null {
  const claude = useAppStore((state) => state.claudeUsageScanState?.enabled ?? null)
  const codex = useAppStore((state) => state.codexUsageScanState?.enabled ?? null)
  const opencode = useAppStore((state) => state.openCodeUsageScanState?.enabled ?? null)
  const muse = useAppStore((state) => state.museUsageScanState?.enabled ?? null)
  const {
    observeClaudeUsage,
    setClaudeUsageEnabled,
    observeCodexUsage,
    setCodexUsageEnabled,
    observeOpenCodeUsage,
    setOpenCodeUsageEnabled,
    observeMuseUsage,
    setMuseUsageEnabled
  } = usageActions()
  const tracked: Partial<Record<TuiAgent, TokenTracking>> = {
    claude: { enabled: claude, observe: observeClaudeUsage, setEnabled: setClaudeUsageEnabled },
    codex: { enabled: codex, observe: observeCodexUsage, setEnabled: setCodexUsageEnabled },
    opencode: {
      enabled: opencode,
      observe: observeOpenCodeUsage,
      setEnabled: setOpenCodeUsageEnabled
    },
    muse: { enabled: muse, observe: observeMuseUsage, setEnabled: setMuseUsageEnabled }
  }
  return tracked[provider.id] ?? null
}

function tokenTrackingLabel(t: Translate): string {
  return t('settings.aiProviders.trackTokens', 'Count tokens')
}

function TokenTrackingRow({ provider }: { provider: AiProvider }): React.JSX.Element | null {
  const t = useTranslate()
  const tracking = useTokenTracking(provider)
  const observe = tracking?.observe
  useEffect(() => observe?.(), [observe])
  return tracking ? (
    <SettingsSwitchRow
      label={tokenTrackingLabel(t)}
      description={t(
        'settings.aiProviders.trackTokensDescription',
        'Reads {{name}}’s session logs for Stats & Usage.',
        { name: provider.name }
      )}
      checked={tracking.enabled === true}
      disabled={tracking.enabled === null}
      onChange={() => {
        useAppStore.getState().recordFeatureInteraction('usage-tracking')
        void tracking.setEnabled(tracking.enabled !== true)
      }}
      ariaLabel={tokenTrackingLabel(t)}
    />
  ) : null
}

export function AiProviderUsageGroup({
  provider,
  target
}: {
  provider: AiProvider
  target: RuntimeClientTarget
}): React.JSX.Element | null {
  const t = useTranslate()
  const hostLabel = useSettingsHostLabel(target)
  const statusBarItems = useAppStore((state) => state.statusBarItems)
  const toggle = getStatusBarToggles().find(({ id }) => id === provider.usage)
  if (!toggle) {
    return null
  }
  const label = t('settings.aiProviders.showInStatusBar', 'Show in the status bar')
  return (
    <SettingsGroup
      id={aiProviderUsageTargetId(provider.id)}
      title={t('settings.aiProviders.usage', 'Usage')}
    >
      <SettingsSwitchRow
        label={label}
        description={toggle.toggleDescription}
        checked={statusBarItems.includes(toggle.id)}
        onChange={() => {
          const state = useAppStore.getState()
          state.recordFeatureInteraction('usage-tracking')
          state.toggleStatusBarItem(toggle.id)
        }}
        ariaLabel={label}
      />
      <StatsHostScope host={{ target, name: target.kind === 'environment' ? hostLabel : null }}>
        {(support, view) =>
          support === 'supported' ? <TokenTrackingRow key={view} provider={provider} /> : null
        }
      </StatsHostScope>
    </SettingsGroup>
  )
}
