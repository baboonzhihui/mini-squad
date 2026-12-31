import { useState } from 'react'
import { AgentIcon } from '@/components/agent/icons/AgentIcon'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store/index'
import type { AiProvider } from '../../../../../shared/ai-providers/ai-provider-catalog'
import type { AiProviderState } from '../../../../../shared/ai-providers/ai-provider-installation'
import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'
import { AgentLaunchSettingsSection } from '../agents/launch/AgentLaunchSettingsSection'
import { AgentPermissionsSetting } from '../agents/permissions/AgentPermissionsSetting'
import type { SettingsHostScope } from '../host-scope/settings-host-scope'
import { SettingsGroup } from '../section-layout/SettingsGroup'
import { AiProviderOwnSettings } from './AiProviderOwnSettings'
import { AiProviderUsageGroup } from './AiProviderUsageGroup'
import { aiProviderStatusLine } from './AiProviderOverview'
import { UninstallAiProviderDialog } from './UninstallAiProviderDialog'
import { useInstallAiProvider } from './use-install-ai-provider'

/** One provider: its accounts, how it starts, its usage, and what only it has. */
export function AiProviderDetail({
  provider,
  state,
  canChange,
  hostScope,
  settings,
  updateSettings,
  accounts,
  onUninstalled
}: {
  provider: AiProvider
  state: AiProviderState
  canChange: boolean
  hostScope: SettingsHostScope
  settings: GlobalSettings
  updateSettings: (updates: Partial<GlobalSettings>) => void | Promise<void>
  accounts: React.ReactNode
  onUninstalled: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const { target } = hostScope
  const { install, pending } = useInstallAiProvider(target)
  const [uninstalling, setUninstalling] = useState(false)
  const openSettingsTarget = useAppStore((store) => store.openSettingsTarget)
  return (
    <>
      <SettingsGroup>
        <div data-settings-row="" className="flex items-center gap-4 py-4">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-lg border border-border/60 bg-muted/40">
            <AgentIcon agent={provider.id} size={22} />
          </span>
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-lg font-semibold leading-tight">{provider.name}</h2>
            <p className="mt-0.5 text-settings-detail text-muted-foreground">
              {state.installed
                ? aiProviderStatusLine({ provider, state }, t)
                : t(
                    'settings.aiProviders.notInstalledDescription',
                    'Not installed. Install it to sign in and use it.'
                  )}
            </p>
          </div>
          {!canChange ? null : state.installed ? (
            <Button variant="outline" size="sm" onClick={() => setUninstalling(true)}>
              {t('settings.aiProviders.uninstall', 'Uninstall')}
            </Button>
          ) : (
            <Button size="sm" disabled={pending} onClick={() => void install(provider)}>
              {t('settings.aiProviders.install', 'Install')}
            </Button>
          )}
        </div>
      </SettingsGroup>
      {state.installed ? (
        <>
          {accounts}
          <AgentLaunchSettingsSection
            part={provider.agents}
            settings={settings}
            updateSettings={updateSettings}
            hostScope={hostScope}
            renderPermissions={(props) => <AgentPermissionsSetting {...props} />}
          />
          <AiProviderUsageGroup provider={provider} target={target} />
          <AiProviderOwnSettings
            provider={provider}
            settings={settings}
            updateSettings={updateSettings}
            hostScope={hostScope}
          />
        </>
      ) : null}
      {uninstalling ? (
        <UninstallAiProviderDialog
          target={target}
          provider={provider}
          state={state}
          onOpenBot={
            target.kind === 'local'
              ? (botId) => {
                  setUninstalling(false)
                  openSettingsTarget({ pane: 'bots', repoId: null, sectionId: botId })
                }
              : undefined
          }
          onClose={() => setUninstalling(false)}
          onUninstalled={() => {
            setUninstalling(false)
            onUninstalled()
          }}
        />
      ) : null}
    </>
  )
}
