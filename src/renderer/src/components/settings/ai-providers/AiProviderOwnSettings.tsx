import { isPairedWebClientWindow } from '@/app-shell/chrome/desktop-window-chrome'
import { useTranslate } from '@/i18n/use-translate'
import type { AiProvider } from '../../../../../shared/ai-providers/ai-provider-catalog'
import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'
import { AgentCacheTimerSection } from '../agents/behavior/AgentCacheTimerSection'
import { CodexHistorySharingSetting } from '../agents/behavior/CodexHistorySharingSetting'
import {
  getClaudeSubagentNavigationDescription,
  getClaudeSubagentNavigationTitle
} from '../agents/behavior/claude-subagent-navigation-copy'
import { CodexTerminalServerIsolationSetting } from '../agents/runtime/CodexTerminalServerIsolationSetting'
import { SettingsSwitchRow } from '../form-controls/SettingsFormControls'
import type { SettingsHostScope } from '../host-scope/settings-host-scope'
import { SettingsGroup } from '../section-layout/SettingsGroup'
import { CLAUDE_OPTIONS_SETTING_ID, CODEX_HISTORY_SHARING_SETTING_ID } from './ai-provider-sub-page'

/** The options only one provider has. */
export function AiProviderOwnSettings({
  provider,
  settings,
  updateSettings,
  hostScope
}: {
  provider: AiProvider
  settings: GlobalSettings
  updateSettings: (updates: Partial<GlobalSettings>) => void | Promise<void>
  hostScope: SettingsHostScope
}): React.JSX.Element | null {
  const t = useTranslate()
  const title = t('settings.aiProviders.ownOptions', 'More')
  if (provider.id === 'codex') {
    return (
      <SettingsGroup title={title}>
        <div id={CODEX_HISTORY_SHARING_SETTING_ID} data-settings-row="">
          <CodexHistorySharingSetting
            settings={settings}
            updateSettings={updateSettings}
            hostScope={hostScope}
          />
        </div>
        {isPairedWebClientWindow() ? null : (
          <CodexTerminalServerIsolationSetting
            settings={settings}
            updateSettings={updateSettings}
          />
        )}
      </SettingsGroup>
    )
  }
  if (provider.id === 'claude') {
    const label = getClaudeSubagentNavigationTitle(t)
    return (
      <>
        <SettingsGroup title={title} id={CLAUDE_OPTIONS_SETTING_ID}>
          <SettingsSwitchRow
            label={label}
            description={getClaudeSubagentNavigationDescription(t)}
            checked={settings.claudeSubagentNavigationEnabled !== false}
            onChange={() =>
              void updateSettings({
                claudeSubagentNavigationEnabled: settings.claudeSubagentNavigationEnabled === false
              })
            }
            ariaLabel={label}
          />
        </SettingsGroup>
        <AgentCacheTimerSection settings={settings} updateSettings={updateSettings} />
      </>
    )
  }
  return null
}
