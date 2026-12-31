import { useEffect } from 'react'
import { Button } from '@/components/ui/button'
import { LoadingSpinner } from '@/components/ui/LoadingSpinner'
import { useTranslate } from '@/i18n/use-translate'
import { runtimeTargetEnvironmentId } from '@/runtime/rpc/targets/runtime-client-target'
import type { TuiAgent } from '../../../../../shared/agent-launch/catalog/tui-agent'
import { aiProviderById } from '../../../../../shared/ai-providers/ai-provider-catalog'
import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'
import type { SettingsHostScope } from '../host-scope/settings-host-scope'
import { AiProviderDetail } from './AiProviderDetail'
import { AiProviderOverview } from './AiProviderOverview'
import { AiProviderSharedSettings } from './AiProviderSharedSettings'
import type { AiProviderSubPage } from './ai-provider-sub-page'
import { useAiProviders } from './use-ai-providers'

export type AiProvidersPageProps = {
  settings: GlobalSettings
  updateSettings: (updates: Partial<GlobalSettings>) => void | Promise<void>
  hostScope: SettingsHostScope
  subPage: AiProviderSubPage | null
  onSubPage: (page: AiProviderSubPage | null) => void
  /** The accounts of one provider, or what every account shares; absent where none are managed. */
  renderAccounts?: (only: TuiAgent | 'shared') => React.ReactNode
  showDeleteAgentHistory?: boolean
  wslSupportedPlatform?: boolean
  wslAvailable?: boolean
  wslDistros?: string[]
  wslCapabilitiesLoading?: boolean
}

/** AI providers on the picked host: the lists with what they share, or one provider's page. */
export function AiProvidersPage({
  subPage,
  onSubPage,
  renderAccounts,
  ...shared
}: AiProvidersPageProps): React.JSX.Element {
  const t = useTranslate()
  const { hostScope, settings, updateSettings } = shared
  const host = runtimeTargetEnvironmentId(hostScope.target)
  const { read, refresh } = useAiProviders(hostScope.target)
  const provider = subPage && subPage.host === host ? aiProviderById(subPage.id) : undefined
  // A bot moved, or an account changed, on another page while this one stayed mounted.
  useEffect(() => refresh(), [refresh, provider])

  if (read.kind === 'loading') {
    return (
      <p
        role="status"
        data-agent-settings-state="pending"
        className="flex items-center gap-2 px-1 text-sm text-muted-foreground"
      >
        <LoadingSpinner className="size-4" />
        {t('settings.aiProviders.loading', 'Reading AI providers…')}
      </p>
    )
  }
  if (read.kind === 'failed') {
    return (
      <div role="alert" data-agent-settings-state="failed" className="space-y-3 px-1">
        <p className="text-sm text-muted-foreground">
          {t(
            'settings.aiProviders.readFailed',
            'Couldn’t read the AI providers. Check the host connection and try again.'
          )}
        </p>
        <Button variant="outline" size="sm" onClick={refresh}>
          {t('auto.components.settings.AgentsPane.retryDetection', 'Retry')}
        </Button>
      </div>
    )
  }
  const state = provider && read.providers.find(({ id }) => id === provider.id)
  if (provider && state) {
    return (
      <AiProviderDetail
        key={provider.id}
        provider={provider}
        state={state}
        canChange={read.canChange}
        hostScope={hostScope}
        settings={settings}
        updateSettings={updateSettings}
        accounts={renderAccounts?.(provider.id)}
        onUninstalled={() => onSubPage(null)}
      />
    )
  }
  return (
    <>
      <AiProviderOverview
        target={hostScope.target}
        providers={read.providers}
        canChange={read.canChange}
        onOpen={({ id }) => onSubPage({ id, host })}
      />
      <AiProviderSharedSettings {...shared} accounts={renderAccounts?.('shared')} />
    </>
  )
}
