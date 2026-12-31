import { useState } from 'react'
import { AlertTriangle, ExternalLink, RefreshCw } from 'lucide-react'
import type { AgentCatalogEntry } from '@/lib/agent-catalog/agent-catalog'
import { openAppHttpLinkFromAnchor } from '@/lib/browser/navigation/app-http-link-open'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import type { TuiAgent } from '../../../../../../shared/agent-launch/catalog/tui-agent'
import { Button } from '../../../ui/button'
import { SettingsGroup } from '../../section-layout/SettingsGroup'
import { getAgentSettingsRowId } from '../agent-settings-navigation'
import { AgentCatalogRow, type AgentCatalogRowProps } from './AgentCatalogRow'

/** One provider's agents: how each starts. A single agent's settings are open from the start. */
export function AgentLaunchRows({
  agents,
  isInstalled,
  detectionPending,
  detectionFailed,
  isRefreshing,
  onRefresh,
  getRowProps
}: {
  agents: readonly AgentCatalogEntry[]
  /** Whether the agent's command line or chat program is on the host. */
  isInstalled: (agent: TuiAgent) => boolean
  detectionPending: boolean
  detectionFailed: boolean
  isRefreshing: boolean
  onRefresh: () => void
  getRowProps: (agent: AgentCatalogEntry, isInstalled: boolean) => AgentCatalogRowProps
}): React.JSX.Element {
  const t = useTranslate()
  const [toggled, setToggled] = useState<ReadonlyMap<TuiAgent, boolean>>(() => new Map())
  const only = agents.length === 1
  return (
    <section
      data-agent-inventory-state={
        detectionFailed ? 'failed' : detectionPending ? 'pending' : 'ready'
      }
      className="space-y-3"
    >
      <SettingsGroup
        title={t('settings.aiProviders.launch', 'Launch')}
        action={
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={onRefresh}
            disabled={isRefreshing}
            className="h-7 gap-1.5 text-xs text-muted-foreground hover:text-foreground"
          >
            <RefreshCw className={cn('size-3', isRefreshing && 'animate-spin')} />
            {isRefreshing
              ? t('auto.components.settings.AgentsPane.c9b33eb5c0', 'Refreshing…')
              : t('settings.aiProviders.detectAgain', 'Detect again')}
          </Button>
        }
      >
        {agents.map((agent) => {
          const installed = isInstalled(agent.id)
          const row = getRowProps(agent, installed)
          return (
            <div
              key={agent.id}
              id={getAgentSettingsRowId(agent.id)}
              data-settings-row=""
              // AgentCatalogRow brings the row's own padding.
              style={{ paddingBlock: 0 }}
            >
              {row.isEnabled && !installed && !detectionPending && !detectionFailed ? (
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1 pt-3 text-xs text-muted-foreground">
                  {t(
                    'settings.aiProviders.commandMissing',
                    '{{agent}}’s command line isn’t on this host yet.',
                    { agent: agent.label }
                  )}
                  <a
                    href={agent.homepageUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={openAppHttpLinkFromAnchor}
                    className="inline-flex items-center gap-1 text-foreground underline underline-offset-4"
                  >
                    {t('settings.aiProviders.installGuide', 'How to install it')}
                    <ExternalLink className="size-3" />
                  </a>
                </p>
              ) : null}
              <AgentCatalogRow
                {...row}
                expanded={toggled.get(agent.id) ?? only}
                onExpandedChange={(expanded) =>
                  setToggled((previous) => new Map(previous).set(agent.id, expanded))
                }
              />
            </div>
          )
        })}
      </SettingsGroup>
      {detectionFailed ? (
        <p className="flex items-center gap-2 px-1 text-xs text-destructive" role="alert">
          <AlertTriangle className="size-3.5 shrink-0" />
          {t(
            'auto.components.settings.AgentsPane.remoteDetectionFailed',
            'Couldn’t detect installed agents. Check the host connection and try again.'
          )}
        </p>
      ) : null}
    </section>
  )
}
