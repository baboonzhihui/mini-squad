import { useAppStore } from '@/store/index'
import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'
import { translateLocalExecutionHostLabel } from '../../../runtime/hosts/display/execution-host-label'
import { AgentAwakeSetting } from '../agents/behavior/AgentAwakeSetting'
import { AgentRuntimeSetting } from '../agents/runtime/AgentRuntimeSetting'
import { DeleteAgentHistoryWithWorkspaceSetting } from '../agents/behavior/DeleteAgentHistoryWithWorkspaceSetting'
import {
  getAgentGeneratedTabTitlesDescription,
  getAgentGeneratedTabTitlesTitle
} from '../agents/behavior/agent-generated-tab-title-copy'
import {
  getAgentStatusHooksDescription,
  getAgentStatusHooksTitle
} from '../agents/behavior/agent-status-hooks-copy'
import {
  getAgentCliUpdateCheckDescription,
  getAgentCliUpdateCheckTitle
} from '../agents/behavior/agent-cli-update-check-copy'
import { SettingsSwitchRow } from '../form-controls/SettingsFormControls'
import { isPairedWebClientWindow } from '@/app-shell/chrome/desktop-window-chrome'
import { AgentLaunchSettingsSection } from '../agents/launch/AgentLaunchSettingsSection'
import {
  AgentPermissionsSetting,
  type AgentPermissionsSettingProps
} from '../agents/permissions/AgentPermissionsSetting'
import type { SettingsHostScope } from '../host-scope/settings-host-scope'
import { UsageDisplaySettings } from './UsageDisplaySettings'
import { runtimeTargetEnvironmentId } from '@/runtime/rpc/targets/runtime-client-target'
import { AgentDefaultSurfaceSection } from '../agents/surfaces/AgentDefaultSurfaceSection'
import { SettingsGroup } from '../section-layout/SettingsGroup'
import { useTranslate } from '@/i18n/use-translate'
import { AgentWorkspaceTrustSetting } from '../agents/behavior/AgentWorkspaceTrustSetting'

type AgentSettingProps = {
  settings: GlobalSettings
  updateSettings: (updates: Partial<GlobalSettings>) => void | Promise<void>
}

type AiProviderSharedSettingsProps = AgentSettingProps & {
  /** Host whose defaults for new agents these are. */
  hostScope: SettingsHostScope
  /** Where accounts live and whether they switch on their own. */
  accounts?: React.ReactNode
  /** Settings only; the New Workspace composer's dialog leaves out this destructive switch. */
  showDeleteAgentHistory?: boolean
  wslSupportedPlatform?: boolean
  wslAvailable?: boolean
  wslDistros?: string[]
  wslCapabilitiesLoading?: boolean
}

/** What every provider shares, under the lists. */
export function AiProviderSharedSettings({
  settings,
  updateSettings,
  hostScope,
  accounts,
  showDeleteAgentHistory = false,
  wslSupportedPlatform,
  wslAvailable,
  wslDistros,
  wslCapabilitiesLoading
}: AiProviderSharedSettingsProps): React.JSX.Element {
  return (
    <>
      <AgentLaunchSettingsSection
        part="defaults"
        settings={settings}
        updateSettings={updateSettings}
        hostScope={hostScope}
        renderPermissions={renderAgentPermissions}
        surface={
          <AgentDefaultSurfaceSection
            key={runtimeTargetEnvironmentId(hostScope.target) ?? 'local'}
            presentation="row"
            settings={settings}
            hostScope={hostScope}
          />
        }
      />
      {accounts}
      <UsageDisplaySettings />
      <SettingsGroup title={translateLocalExecutionHostLabel()}>
        <AgentRuntimeSetting
          settings={settings}
          updateSettings={updateSettings}
          refresh={() =>
            useAppStore
              .getState()
              .refreshDetectedAgents(undefined, { wakeWslDistro: true, userInitiated: true })
          }
          wslSupportedPlatform={wslSupportedPlatform}
          wslAvailable={wslAvailable}
          wslDistros={wslDistros}
          wslCapabilitiesLoading={wslCapabilitiesLoading}
        />
        <AgentStatusHooksSetting settings={settings} updateSettings={updateSettings} />
        <AgentCliUpdateCheckSetting settings={settings} updateSettings={updateSettings} />
        {!isPairedWebClientWindow() ? (
          <AgentWorkspaceTrustSetting settings={settings} updateSettings={updateSettings} />
        ) : null}
        <AgentGeneratedTabTitlesSetting settings={settings} updateSettings={updateSettings} />
        {!isPairedWebClientWindow() ? (
          <AgentAwakeSetting settings={settings} updateSettings={updateSettings} />
        ) : null}
      </SettingsGroup>
      {showDeleteAgentHistory && !isPairedWebClientWindow() ? (
        <SettingsGroup>
          <DeleteAgentHistoryWithWorkspaceSetting settings={settings} hostScope={hostScope} />
        </SettingsGroup>
      ) : null}
    </>
  )
}

function renderAgentPermissions(props: AgentPermissionsSettingProps): React.ReactNode {
  return <AgentPermissionsSetting {...props} />
}

function AgentStatusHooksSetting({ settings, updateSettings }: AgentSettingProps) {
  const t = useTranslate()
  const enabled = settings.agentStatusHooksEnabled !== false
  return (
    <SettingsSwitchRow
      label={getAgentStatusHooksTitle(t)}
      description={getAgentStatusHooksDescription(t)}
      checked={enabled}
      onChange={() => updateSettings({ agentStatusHooksEnabled: !enabled })}
      ariaLabel={getAgentStatusHooksTitle(t)}
    />
  )
}

function AgentCliUpdateCheckSetting({ settings, updateSettings }: AgentSettingProps) {
  const t = useTranslate()
  const enabled = settings.checkAgentCliUpdates !== false
  return (
    <SettingsSwitchRow
      label={getAgentCliUpdateCheckTitle(t)}
      description={getAgentCliUpdateCheckDescription(t)}
      checked={enabled}
      onChange={() => {
        const next = !enabled
        if (!next) {
          useAppStore.getState().clearAgentCliUpdates()
        }
        void updateSettings({ checkAgentCliUpdates: next })
      }}
      ariaLabel={getAgentCliUpdateCheckTitle(t)}
    />
  )
}

function AgentGeneratedTabTitlesSetting({ settings, updateSettings }: AgentSettingProps) {
  const t = useTranslate()
  const enabled = settings.tabAutoGenerateTitle === true
  return (
    <SettingsSwitchRow
      label={getAgentGeneratedTabTitlesTitle(t)}
      description={getAgentGeneratedTabTitlesDescription(t)}
      checked={enabled}
      onChange={() => updateSettings({ tabAutoGenerateTitle: !enabled })}
      ariaLabel={getAgentGeneratedTabTitlesTitle(t)}
    />
  )
}
