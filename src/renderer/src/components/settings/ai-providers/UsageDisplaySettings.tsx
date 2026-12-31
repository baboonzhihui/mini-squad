import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store/index'
import { getStatusBarUsageFormatEntry } from '../appearance/appearance-status-bar-usage-format-search'
import {
  getUsagePercentageDisplayEntry,
  USAGE_PERCENTAGE_DISPLAY_SETTING_ID
} from '../appearance/appearance-usage-percentage-search'
import { StatusBarUsageFormatSetting } from '../appearance/StatusBarUsageFormatSetting'
import { SettingsRow } from '../form-controls/SettingsFormControls'
import { SettingsSegmentedControl } from '../form-controls/SettingsSegmentedControl'
import { SearchableSetting } from '../section-layout/SearchableSetting'
import { SettingsGroup } from '../section-layout/SettingsGroup'

/** How every provider's usage reads in the status bar. */
export function UsageDisplaySettings(): React.JSX.Element {
  const t = useTranslate()
  const display = useAppStore((state) => state.usagePercentageDisplay)
  const setDisplay = useAppStore((state) => state.setUsagePercentageDisplay)
  const format = useAppStore((state) => state.statusBarUsageFormat)
  const setFormat = useAppStore((state) => state.setStatusBarUsageFormat)
  const displayEntry = getUsagePercentageDisplayEntry()
  const formatEntry = getStatusBarUsageFormatEntry()
  return (
    <SettingsGroup title={t('settings.aiProviders.usageDisplay', 'Usage display')}>
      <SearchableSetting id={USAGE_PERCENTAGE_DISPLAY_SETTING_ID} forceVisible {...displayEntry}>
        <SettingsRow
          label={displayEntry.title}
          description={displayEntry.description}
          control={
            <SettingsSegmentedControl
              ariaLabel={displayEntry.title}
              value={display}
              onChange={setDisplay}
              options={[
                {
                  value: 'used',
                  label: t(
                    'auto.components.settings.AppearanceWindowSidebarSection.usagePercentageDisplayUsed',
                    'Used'
                  )
                },
                {
                  value: 'remaining',
                  label: t(
                    'auto.components.settings.AppearanceWindowSidebarSection.usagePercentageDisplayRemaining',
                    'Remaining'
                  )
                }
              ]}
            />
          }
        />
      </SearchableSetting>
      <SearchableSetting forceVisible {...formatEntry}>
        <div className="pb-3">
          <StatusBarUsageFormatSetting format={format} onChange={setFormat} />
        </div>
      </SearchableSetting>
    </SettingsGroup>
  )
}
