import { useEffect, useState } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { uiDateTimeFormat } from '@/i18n/ui-intl-formatters'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { runtimeTargetEnvironmentId } from '@/runtime/rpc/targets/runtime-client-target'
import type { DeletedBotGroupRecord } from '@/lib/bot-group-cleanup'
import { SettingsGroup } from '../section-layout/SettingsGroup'
import { SearchableSetting } from '../section-layout/SearchableSetting'
import { getWorkspaceCleanupSettingsSearchParts } from './workspace-cleanup-settings-search'
import { CLEANUP_HOST_TIMEOUT_MS, useWorkspaceCleanupRunRevision } from './use-group-cleanup-policy'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { hasRuntimeRpcErrorCode } from '../../../../../shared/remote-runtime/rpc/runtime-rpc-error-code'
import { errorMessage } from '../../../../../shared/errors/error-message'

type DeletedRecordsState =
  | { state: 'loading' }
  | { state: 'unsupported' }
  | { state: 'error'; message: string }
  | { state: 'ready'; records: DeletedBotGroupRecord[] }

/** Groups the host deleted by itself, with what each last concluded. */
export function WorkspaceCleanupDeletedGroups({
  owner
}: {
  owner: RuntimeClientTarget
}): React.JSX.Element | null {
  const t = useTranslate()
  const search = getWorkspaceCleanupSettingsSearchParts()
  const ownerKey = runtimeTargetEnvironmentId(owner) ?? 'local'
  const runs = useWorkspaceCleanupRunRevision(owner)
  const [retries, setRetries] = useState(0)
  const [recordsState, setRecordsState] = useState<{
    ownerKey: string
    data: DeletedRecordsState
  } | null>(null)

  useEffect(() => {
    let current = true
    void callRuntimeRpc<{ records: DeletedBotGroupRecord[] }>(
      owner,
      'bots.groups.deletedRecords',
      null,
      { timeoutMs: CLEANUP_HOST_TIMEOUT_MS }
    ).then(
      (result) => {
        if (current) {
          setRecordsState({
            ownerKey,
            data: { state: 'ready', records: result.records }
          })
        }
      },
      (error: unknown) => {
        if (!current) {
          return
        }
        setRecordsState({
          ownerKey,
          data: hasRuntimeRpcErrorCode(error, 'method_not_found')
            ? { state: 'unsupported' }
            : { state: 'error', message: errorMessage(error) }
        })
      }
    )
    return () => {
      current = false
    }
  }, [owner, ownerKey, runs, retries])

  const records =
    recordsState?.ownerKey === ownerKey ? recordsState.data : ({ state: 'loading' } as const)
  if (records.state === 'unsupported') {
    return null
  }
  return (
    <SearchableSetting {...search.deletedGroups} forceVisible>
      <SettingsGroup title={search.deletedGroups.title}>
        {records.state === 'loading' ? (
          <p data-settings-row="" className="py-3 text-xs text-muted-foreground">
            {t('components.settings.workspaceCleanup.deletedGroups.loading', 'Loading records…')}
          </p>
        ) : records.state === 'error' ? (
          <p data-settings-row="" className="py-3 text-xs text-muted-foreground">
            {t(
              'components.settings.workspaceCleanup.deletedGroups.loadFailed',
              "Couldn't load deleted group records: {{error}}",
              { error: records.message }
            )}{' '}
            <button
              type="button"
              onClick={() => setRetries((value) => value + 1)}
              className="underline decoration-muted-foreground/50 underline-offset-4 hover:text-foreground"
            >
              {t('components.settings.workspaceCleanup.retry', 'Try again')}
            </button>
          </p>
        ) : records.records.length === 0 ? (
          <p data-settings-row="" className="py-3 text-xs text-muted-foreground">
            {t(
              'components.settings.workspaceCleanup.deletedGroups.empty',
              'No groups have been auto-deleted yet.'
            )}
          </p>
        ) : (
          records.records.map((record) => (
            <div
              key={`${record.id}:${record.deletedAt}`}
              data-settings-row=""
              data-testid="deleted-group-record"
              className="space-y-1 py-3"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                <span className="min-w-0 break-words text-sm font-medium">{record.name}</span>
                <span className="shrink-0 whitespace-nowrap text-xs text-muted-foreground tabular-nums">
                  {uiDateTimeFormat({
                    month: 'short',
                    day: 'numeric',
                    hour: 'numeric',
                    minute: '2-digit'
                  }).format(record.deletedAt)}
                </span>
              </div>
              <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">
                {record.conclusion ??
                  t(
                    'components.settings.workspaceCleanup.deletedGroups.noConclusion',
                    'No final conclusion recorded.'
                  )}
              </p>
            </div>
          ))
        )}
      </SettingsGroup>
    </SearchableSetting>
  )
}
