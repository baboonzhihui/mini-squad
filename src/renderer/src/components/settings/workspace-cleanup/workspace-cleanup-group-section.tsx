import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { useTranslate } from '@/i18n/use-translate'
import { uiDateTimeFormat } from '@/i18n/ui-intl-formatters'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { runtimeTargetEnvironmentId } from '@/runtime/rpc/targets/runtime-client-target'
import { onWorkspaceCleanupRunFinished } from '@/components/workspace-cleanup/events/workspace-cleanup-run-finished-window-event'
import { Collapse } from '@/components/ui/collapse'
import { Switch } from '@/components/ui/switch'
import { NumberField, SettingsRow } from '../form-controls/SettingsFormControls'
import { SettingsGroup } from '../section-layout/SettingsGroup'
import { SearchableSetting } from '../section-layout/SearchableSetting'
import { getWorkspaceCleanupSettingsSearchParts } from './workspace-cleanup-settings-search'
import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { hasRuntimeRpcErrorCode } from '../../../../../shared/remote-runtime/rpc/runtime-rpc-error-code'
import { errorMessage } from '../../../../../shared/errors/error-message'
import {
  BOT_GROUP_CLEANUP_DEFAULT_DAYS,
  BOT_GROUP_CLEANUP_MAX_DAYS,
  BOT_GROUP_CLEANUP_MIN_DAYS,
  getDefaultBotGroupCleanupPolicy,
  normalizeBotGroupCleanupPolicy,
  type BotGroupCleanupPolicy
} from '../../../../../shared/bots/bot-group-cleanup-policy'
import type { DeletedBotGroupRecord } from '@/lib/bot-group-cleanup'

const HOST_TIMEOUT_MS = 15_000

type DeletedRecordsState =
  | { state: 'loading' }
  | { state: 'unsupported' }
  | { state: 'error'; message: string }
  | { state: 'ready'; records: DeletedBotGroupRecord[] }

type HostSettings = { settings: Partial<GlobalSettings> }

export function WorkspaceCleanupGroupSection({
  owner,
  localSettings,
  updateLocalSettings,
  showRules,
  showRecords
}: {
  owner: RuntimeClientTarget
  localSettings: GlobalSettings | null
  updateLocalSettings: (updates: Partial<GlobalSettings>) => Promise<void> | void
  showRules: boolean
  showRecords: boolean
}): React.JSX.Element | null {
  const t = useTranslate()
  const search = getWorkspaceCleanupSettingsSearchParts()
  const environmentId = runtimeTargetEnvironmentId(owner)
  const ownerKey = environmentId ?? 'local'
  const [saving, setSaving] = useState(false)
  const [remotePolicy, setRemotePolicy] = useState<{
    environmentId: string
    policy: BotGroupCleanupPolicy | 'unsupported'
  } | null>(null)
  const [recordsState, setRecordsState] = useState<{
    ownerKey: string
    data: DeletedRecordsState
  } | null>(null)
  const [revision, setRevision] = useState(0)

  useEffect(
    () =>
      onWorkspaceCleanupRunFinished((detail) => {
        if ((detail.environmentId ?? 'local') === ownerKey) {
          setRevision((value) => value + 1)
        }
      }),
    [ownerKey]
  )

  useEffect(() => {
    if (!environmentId) {
      return
    }
    let current = true
    void callRuntimeRpc<HostSettings>(
      { kind: 'environment', environmentId },
      'settings.get',
      undefined,
      { timeoutMs: HOST_TIMEOUT_MS }
    ).then(
      (result) => {
        if (!current) {
          return
        }
        setRemotePolicy({
          environmentId,
          policy: result.settings.groupCleanupPolicy
            ? normalizeBotGroupCleanupPolicy(result.settings.groupCleanupPolicy)
            : 'unsupported'
        })
      },
      () => {
        if (current) {
          setRemotePolicy({ environmentId, policy: 'unsupported' })
        }
      }
    )
    return () => {
      current = false
    }
  }, [environmentId, revision])

  useEffect(() => {
    let current = true
    void callRuntimeRpc<{ records: DeletedBotGroupRecord[] }>(
      owner,
      'bots.groups.deletedRecords',
      null,
      { timeoutMs: HOST_TIMEOUT_MS }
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
  }, [owner, ownerKey, revision])

  const policy: BotGroupCleanupPolicy | null = environmentId
    ? remotePolicy?.environmentId === environmentId && remotePolicy.policy !== 'unsupported'
      ? remotePolicy.policy
      : null
    : localSettings
      ? normalizeBotGroupCleanupPolicy(localSettings.groupCleanupPolicy)
      : getDefaultBotGroupCleanupPolicy()

  const savePolicy = useCallback(
    async (nextPolicy: BotGroupCleanupPolicy): Promise<void> => {
      setSaving(true)
      try {
        if (environmentId) {
          const result = await callRuntimeRpc<HostSettings>(
            { kind: 'environment', environmentId },
            'settings.update',
            { groupCleanupPolicy: nextPolicy },
            { timeoutMs: HOST_TIMEOUT_MS }
          )
          setRemotePolicy({
            environmentId,
            policy: normalizeBotGroupCleanupPolicy(result.settings.groupCleanupPolicy)
          })
        } else {
          await updateLocalSettings({ groupCleanupPolicy: nextPolicy })
        }
      } catch (error) {
        toast.error(
          t(
            'components.settings.workspaceCleanup.groupPolicy.updateFailed',
            "Couldn't save group cleanup settings."
          ),
          { description: errorMessage(error) }
        )
      } finally {
        setSaving(false)
      }
    },
    [environmentId, t, updateLocalSettings]
  )

  const records =
    recordsState?.ownerKey === ownerKey ? recordsState.data : ({ state: 'loading' } as const)

  const renderRules = showRules && policy !== null
  const renderRecords = showRecords && records.state !== 'unsupported'

  if (!renderRules && !renderRecords) {
    return null
  }

  return (
    <>
      {renderRules ? (
        <SettingsGroup
          title={t(
            'components.settings.workspaceCleanup.groupPolicy.title',
            'Group archive and cleanup'
          )}
        >
          <SearchableSetting {...search.groupAutoArchive}>
            <SettingsRow
              label={search.groupAutoArchive.title}
              description={t(
                'components.settings.workspaceCleanup.groupPolicy.autoArchiveDescription',
                'No activity for {{count}} days. Just opening a group does not count.',
                {
                  count: policy.autoArchive.afterDays,
                  defaultValue_one: 'No activity for 1 day. Just opening a group does not count.'
                }
              )}
              control={
                <Switch
                  checked={policy.autoArchive.enabled}
                  disabled={saving}
                  aria-label={search.groupAutoArchive.title}
                  onCheckedChange={(enabled) =>
                    void savePolicy({
                      ...policy,
                      autoArchive: { ...policy.autoArchive, enabled }
                    })
                  }
                />
              }
            />
            <Collapse open={policy.autoArchive.enabled}>
              <div className="mb-2 ml-4 border-l border-border pl-4">
                <NumberField
                  label={t(
                    'components.settings.workspaceCleanup.groupPolicy.autoArchiveDays',
                    'Inactive for'
                  )}
                  value={policy.autoArchive.afterDays}
                  defaultValue={BOT_GROUP_CLEANUP_DEFAULT_DAYS}
                  min={BOT_GROUP_CLEANUP_MIN_DAYS}
                  max={BOT_GROUP_CLEANUP_MAX_DAYS}
                  integer
                  suffix={t('components.settings.workspaceCleanup.rules.days', 'days')}
                  disabled={saving}
                  onChange={(afterDays) =>
                    void savePolicy({
                      ...policy,
                      autoArchive: { ...policy.autoArchive, afterDays }
                    })
                  }
                />
              </div>
            </Collapse>
          </SearchableSetting>

          <SearchableSetting {...search.groupAutoDelete}>
            <SettingsRow
              label={search.groupAutoDelete.title}
              description={t(
                'components.settings.workspaceCleanup.groupPolicy.autoDeleteDescription',
                'No activity for {{count}} days after archiving. Permanently deletes chat history and to-dos; bots are not deleted.',
                {
                  count: policy.autoDelete.afterDays,
                  defaultValue_one:
                    'No activity for 1 day after archiving. Permanently deletes chat history and to-dos; bots are not deleted.'
                }
              )}
              control={
                <Switch
                  checked={policy.autoDelete.enabled}
                  disabled={saving}
                  aria-label={search.groupAutoDelete.title}
                  onCheckedChange={(enabled) =>
                    void savePolicy({
                      ...policy,
                      autoDelete: { ...policy.autoDelete, enabled }
                    })
                  }
                />
              }
            />
            <Collapse open={policy.autoDelete.enabled}>
              <div className="mb-2 ml-4 border-l border-border pl-4">
                <NumberField
                  label={t(
                    'components.settings.workspaceCleanup.groupPolicy.autoDeleteDays',
                    'After archiving'
                  )}
                  value={policy.autoDelete.afterDays}
                  defaultValue={BOT_GROUP_CLEANUP_DEFAULT_DAYS}
                  min={BOT_GROUP_CLEANUP_MIN_DAYS}
                  max={BOT_GROUP_CLEANUP_MAX_DAYS}
                  integer
                  suffix={t('components.settings.workspaceCleanup.rules.days', 'days')}
                  disabled={saving}
                  onChange={(afterDays) =>
                    void savePolicy({
                      ...policy,
                      autoDelete: { ...policy.autoDelete, afterDays }
                    })
                  }
                />
              </div>
            </Collapse>
          </SearchableSetting>
        </SettingsGroup>
      ) : null}

      {renderRecords ? (
        <SearchableSetting {...search.deletedGroups} forceVisible>
          <SettingsGroup
            title={t(
              'components.settings.workspaceCleanup.deletedGroups.title',
              'Auto-deleted groups'
            )}
          >
            {records.state === 'loading' ? (
              <p data-settings-row="" className="py-3 text-xs text-muted-foreground">
                {t(
                  'components.settings.workspaceCleanup.deletedGroups.loading',
                  'Loading records…'
                )}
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
                  onClick={() => setRevision((value) => value + 1)}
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
      ) : null}
    </>
  )
}
