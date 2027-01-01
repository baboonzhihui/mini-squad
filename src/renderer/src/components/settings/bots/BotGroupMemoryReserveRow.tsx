import { useTranslate } from '@/i18n/use-translate'
import { botHostTarget } from '@/lib/bot-hosts'
import {
  DEFAULT_GROUP_MEMORY_RESERVE_GB,
  MAX_GROUP_MEMORY_RESERVE_GB,
  MIN_GROUP_MEMORY_RESERVE_GB
} from '../../../../../shared/bots-global-settings'
import type { ExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import { NumberField } from '../form-controls/SettingsFormControls'
import {
  getHostSettingUnsupportedNote,
  getHostSettingUpdateFailedMessage,
  useHostSetting
} from '../host-scope/use-host-setting'
import { getBotGroupMemoryReserveSearchEntry } from './bot-group-memory-reserve-search'

export function BotGroupMemoryReserveRow({
  value,
  note,
  disabled,
  onChange
}: {
  value: number | undefined
  /** Replaces the description while this computer's value cannot be changed. */
  note?: string
  disabled?: boolean
  onChange: (gb: number) => void
}): React.JSX.Element {
  const t = useTranslate()
  const entry = getBotGroupMemoryReserveSearchEntry()
  return (
    <NumberField
      label={entry.title}
      description={note ?? entry.description}
      value={value}
      defaultValue={DEFAULT_GROUP_MEMORY_RESERVE_GB}
      min={MIN_GROUP_MEMORY_RESERVE_GB}
      max={MAX_GROUP_MEMORY_RESERVE_GB}
      integer
      suffix={t('settings.bots.groupMemoryReserveUnit', 'GB')}
      disabled={disabled}
      onChange={onChange}
    />
  )
}

/** A server queues its own groups, so its row reads and writes that server. */
export function ServerGroupMemoryReserveRow({
  hostId,
  host
}: {
  hostId: ExecutionHostId
  host: string
}): React.JSX.Element {
  const t = useTranslate()
  const reserve = useHostSetting({
    owner: botHostTarget(hostId),
    settingKey: 'groupMemoryReserveGb',
    localSettings: {},
    updateLocalSettings: () => {},
    updateFailedMessage: getHostSettingUpdateFailedMessage(host, t)
  })
  const { state } = reserve.setting
  return (
    <BotGroupMemoryReserveRow
      value={'value' in reserve.setting ? reserve.setting.value : undefined}
      note={
        state === 'error'
          ? t('components.settings.hostScope.loadFailed', 'Could not load settings for this host.')
          : state === 'unsupported' || reserve.readOnly
            ? getHostSettingUnsupportedNote(host, t)
            : undefined
      }
      disabled={state !== 'ready' || reserve.readOnly}
      onChange={(gb) => void reserve.update(gb)}
    />
  )
}
