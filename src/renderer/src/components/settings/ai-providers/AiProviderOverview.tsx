import { useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { AgentIcon } from '@/components/agent/icons/AgentIcon'
import { Button } from '@/components/ui/button'
import { LoadingSpinner } from '@/components/ui/LoadingSpinner'
import { useAppStore } from '@/store/index'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import {
  AI_PROVIDERS,
  type AiProvider
} from '../../../../../shared/ai-providers/ai-provider-catalog'
import type { AiProviderState } from '../../../../../shared/ai-providers/ai-provider-installation'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { matchesSettingsSearch } from '../search/settings-search'
import { SettingsGroup } from '../section-layout/SettingsGroup'
import { SettingsGroupDisclosure } from '../section-layout/SettingsGroupDisclosure'
import { useInstallAiProvider } from './use-install-ai-provider'

type ListedProvider = { provider: AiProvider; state: AiProviderState }

export function aiProviderUseLabel(kind: AiProvider['kind'], t: Translate): string {
  return kind === 'bot'
    ? t('settings.aiProviders.runsBots', 'Runs bots')
    : kind === 'usage'
      ? t('settings.aiProviders.showsUsage', 'Workspaces and plan usage')
      : t('settings.aiProviders.workspacesOnly', 'Workspaces only')
}

/** Its sign-in, the bots on it, and what it is for, in one line. */
export function aiProviderStatusLine({ provider, state }: ListedProvider, t: Translate): string {
  return [
    state.signedIn === undefined
      ? null
      : state.signedIn
        ? t('settings.aiProviders.signedIn', 'Signed in')
        : t('settings.aiProviders.signedOut', 'Not signed in'),
    state.bots.length > 0
      ? t('settings.aiProviders.botsOnIt', 'Bots using it: {{number}}', {
          number: state.bots.length
        })
      : null,
    aiProviderUseLabel(provider.kind, t)
  ]
    .filter((part) => part !== null)
    .join(' · ')
}

function ProviderIdentity({
  provider,
  line
}: {
  provider: AiProvider
  line: string
}): React.JSX.Element {
  return (
    <>
      <span className="flex size-8 shrink-0 items-center justify-center rounded-lg border border-border/60 bg-muted/40">
        <AgentIcon agent={provider.id} size={18} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-medium text-foreground">{provider.name}</span>
        <span className="mt-0.5 block text-settings-detail text-muted-foreground">{line}</span>
      </span>
    </>
  )
}

function InstalledRow({
  listed,
  onOpen
}: {
  listed: ListedProvider
  onOpen: () => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <button
      type="button"
      data-settings-row=""
      data-settings-row-hover=""
      onClick={onOpen}
      className="relative isolate flex w-full items-center gap-3.5 py-3 text-left outline-none after:absolute after:-inset-x-5 after:-top-px after:bottom-0 after:-z-10 hover:after:bg-foreground/5 focus-visible:after:rounded-md focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-ring"
    >
      <ProviderIdentity provider={listed.provider} line={aiProviderStatusLine(listed, t)} />
      <ChevronRight className="size-4 shrink-0 text-muted-foreground" />
    </button>
  )
}

function AvailableRow({
  listed: { provider, state },
  target,
  onInstalled
}: {
  listed: ListedProvider
  target: RuntimeClientTarget
  onInstalled: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const { install, pending } = useInstallAiProvider(target)
  return (
    <div data-settings-row="" className="flex items-center gap-3.5 py-3">
      <ProviderIdentity
        provider={provider}
        line={
          state.savedSignIn
            ? `${t('settings.aiProviders.signInKept', 'Sign-in kept')} · ${aiProviderUseLabel(provider.kind, t)}`
            : aiProviderUseLabel(provider.kind, t)
        }
      />
      <Button
        variant="outline"
        size="xs"
        disabled={pending}
        aria-label={t('settings.aiProviders.installNamed', 'Install {{name}}', {
          name: provider.name
        })}
        onClick={() => void install(provider).then((installed) => installed && onInstalled())}
      >
        {pending ? <LoadingSpinner className="size-3" /> : null}
        {t('settings.aiProviders.install', 'Install')}
      </Button>
    </div>
  )
}

/** The providers installed on the host, then those it could install, the plain command lines folded. */
export function AiProviderOverview({
  target,
  providers,
  canChange,
  onOpen
}: {
  target: RuntimeClientTarget
  providers: readonly AiProviderState[]
  canChange: boolean
  onOpen: (provider: AiProvider) => void
}): React.JSX.Element {
  const t = useTranslate()
  const query = useAppStore((state) => state.settingsSearchQuery)
  const [cliOpen, setCliOpen] = useState(false)
  const named = AI_PROVIDERS.flatMap((provider): ListedProvider[] => {
    const state = providers.find(({ id }) => id === provider.id)
    return state ? [{ provider, state }] : []
  })
  const matching = named.filter(({ provider }) =>
    matchesSettingsSearch(query, {
      title: provider.name,
      keywords: [provider.id, ...provider.agents]
    })
  )
  // A search for the page itself, not one provider, keeps the whole list.
  const listed = matching.length > 0 ? matching : named
  const installed = listed.filter(({ state }) => state.installed)
  const available = listed.filter(({ state }) => !state.installed)
  const availableCli = available.filter(({ provider }) => provider.kind === 'cli')
  const row = (entry: ListedProvider): React.JSX.Element => (
    <AvailableRow
      key={entry.provider.id}
      listed={entry}
      target={target}
      onInstalled={() => onOpen(entry.provider)}
    />
  )
  return (
    <>
      <SettingsGroup
        title={t('settings.aiProviders.installed', 'Installed')}
        description={
          canChange
            ? undefined
            : t(
                'settings.aiProviders.hostTooOld',
                'Update Squad on this host to install or uninstall providers there.'
              )
        }
      >
        {installed.map((entry) => (
          <InstalledRow
            key={entry.provider.id}
            listed={entry}
            onOpen={() => onOpen(entry.provider)}
          />
        ))}
        {named.some(({ state }) => state.installed) ? null : (
          <p data-settings-row="" className="py-4 text-sm text-muted-foreground">
            {t(
              'settings.aiProviders.noneInstalled',
              'None yet. Install the one you use to start working with it.'
            )}
          </p>
        )}
      </SettingsGroup>
      {available.length > 0 ? (
        <SettingsGroup title={t('settings.aiProviders.available', 'Available to install')}>
          {available.filter(({ provider }) => provider.kind !== 'cli').map(row)}
          {availableCli.length > 0 ? (
            <SettingsGroupDisclosure
              flush
              label={t('settings.aiProviders.moreCommandLines', 'More command lines')}
              description={String(availableCli.length)}
              open={cliOpen || matching.length < named.length}
              onOpenChange={setCliOpen}
            >
              {availableCli.map(row)}
            </SettingsGroupDisclosure>
          ) : null}
        </SettingsGroup>
      ) : null}
    </>
  )
}
