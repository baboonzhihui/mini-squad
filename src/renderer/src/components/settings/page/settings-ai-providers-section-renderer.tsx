import { AccountsPane } from '../accounts/AccountsPane'
import { AI_PROVIDERS_SETTINGS_SECTION_ID } from '../ai-providers/ai-provider-sub-page'
import { AiProvidersPage } from '../ai-providers/AiProvidersPage'
import { LOCAL_SETTINGS_HOST_SCOPE } from '../host-scope/settings-host-scope'
import { SettingsHostScopeUnavailableNotice } from '../host-scope/SettingsHostScopePicker'
import { SettingsSection } from '../section-layout/SettingsSection'
import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import { getProviderAccountsOwnerKey } from '@/runtime/provider-accounts/observations/runtime-provider-accounts-client'
import { wslHostDistroForTarget } from '@/runtime/provider-accounts/ownership/wsl-host-account-owner'
import type { TuiAgent } from '../../../../../shared/agent-launch/catalog/tui-agent'
import type { SettingsRenderContext } from './settings-render-context'

function renderAccounts(
  { model, terminal }: SettingsRenderContext,
  only: TuiAgent | 'shared'
): React.JSX.Element {
  // A WSL host's orcad has no account services; this desktop owns its distro's accounts.
  const wslHostDistro = wslHostDistroForTarget(
    model.settingsHostScope.target,
    model.runtimeEnvironments
  )
  const host = wslHostDistro
    ? {
        hostScope: LOCAL_SETTINGS_HOST_SCOPE,
        wslHostDistro,
        wslSupportedPlatform: terminal.localWslSupportedPlatform,
        wslAvailable: terminal.localWindowsRuntimeCapabilities.wslAvailable,
        wslDistros: terminal.localWindowsRuntimeCapabilities.wslDistros,
        wslCapabilitiesLoading: terminal.localWindowsRuntimeCapabilities.isLoading
      }
    : {
        hostScope: model.settingsHostScope,
        wslSupportedPlatform: terminal.runtimeWslSupportedPlatform,
        wslAvailable: terminal.windowsTerminalCapabilities.wslAvailable,
        wslDistros: terminal.windowsTerminalCapabilities.wslDistros,
        wslCapabilitiesLoading: terminal.windowsTerminalCapabilities.isLoading,
        accountOwnerPlatform: terminal.windowsTerminalCapabilities.hostPlatform
      }
  return (
    <AccountsPane
      key={`${only}:${wslHostDistro ?? getProviderAccountsOwnerKey(model.settingsHostScope.target)}`}
      only={only}
      nativeAccounts={model.nativeAccounts}
      onAccountLocationChange={model.releaseNativeAccounts}
      settings={model.settings}
      updateSettings={model.updateSettings}
      updateSettingsOrThrow={model.updateSettingsOrThrow}
      {...host}
    />
  )
}

export function renderAiProvidersSettingsSection(
  context: SettingsRenderContext,
  t: Translate = translate
): React.JSX.Element {
  const { model, navigation, terminal, view } = context
  const id = AI_PROVIDERS_SETTINGS_SECTION_ID
  return (
    <SettingsSection
      id={id}
      title={t('settings.aiProviders.title', 'AI providers')}
      description={t(
        'settings.aiProviders.description',
        'Install the ones you use. Each one’s sign-in, launch settings and usage are on its page.'
      )}
      searchEntries={navigation.getSectionSearchEntries(id)}
      // A provider's page draws its own header: its icon, name and status.
      hideHeader={model.aiProviderSubPage !== null}
    >
      {!view.isSectionMounted(id) ? null : !model.settingsHostScope.available ? (
        <SettingsHostScopeUnavailableNotice />
      ) : (
        <AiProvidersPage
          settings={model.settings}
          updateSettings={model.updateSettings}
          hostScope={model.settingsHostScope}
          subPage={model.aiProviderSubPage}
          onSubPage={model.setAiProviderSubPage}
          renderAccounts={(only) => renderAccounts(context, only)}
          showDeleteAgentHistory
          wslSupportedPlatform={terminal.localWslSupportedPlatform}
          wslAvailable={terminal.localWindowsRuntimeCapabilities.wslAvailable}
          wslDistros={terminal.localWindowsRuntimeCapabilities.wslDistros}
          wslCapabilitiesLoading={terminal.localWindowsRuntimeCapabilities.isLoading}
        />
      )}
    </SettingsSection>
  )
}
