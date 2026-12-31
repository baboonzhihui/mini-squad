import { useTranslate } from '@/i18n/use-translate'
import { Collapse } from '@/components/ui/collapse'
import { Switch } from '@/components/ui/switch'
import { NumberField, SettingsRow } from '../form-controls/SettingsFormControls'
import { SettingsGroup } from '../section-layout/SettingsGroup'
import { SearchableSetting } from '../section-layout/SearchableSetting'
import { getWorkspaceCleanupSettingsSearchParts } from './workspace-cleanup-settings-search'
import type { GroupCleanupPolicyState } from './use-group-cleanup-policy'
import {
  BOT_GROUP_CLEANUP_DEFAULT_DAYS,
  BOT_GROUP_CLEANUP_MAX_DAYS,
  BOT_GROUP_CLEANUP_MIN_DAYS
} from '../../../../../shared/bots/bot-group-cleanup-policy'

/** After how many days a group is archived, and an archived one deleted. */
export function WorkspaceCleanupGroupSection({
  policy,
  saving,
  savePolicy
}: GroupCleanupPolicyState): React.JSX.Element | null {
  const t = useTranslate()
  const search = getWorkspaceCleanupSettingsSearchParts()
  if (!policy) {
    return null
  }
  return (
    <SettingsGroup title={t('components.settings.workspaceCleanup.groupPolicy.title', 'Settings')}>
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
  )
}
