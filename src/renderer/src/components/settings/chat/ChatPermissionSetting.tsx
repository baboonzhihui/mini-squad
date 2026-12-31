import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'
import { AGENT_CHAT_PERMISSION_MODES } from '../../../../../shared/agent-launch/permissions/agent-chat-permission-mode'
import { NativeChatPermissionModePicker } from '../../native-chat/session/options/controls/NativeChatPermissionModePicker'
import { SettingsRow } from '../form-controls/SettingsFormControls'
import { SearchableSetting } from '../section-layout/SearchableSetting'
import { getChatPermissionSearchEntry } from './chat-permission-search'
import { useChatPermissionSettings } from './use-chat-permission-settings'

/** Only for a host too old to keep a permission per agent; others set it on the provider's page. */
export function ChatPermissionSetting({
  settings,
  updateSettings,
  forceVisible
}: {
  settings: GlobalSettings
  updateSettings: (updates: Partial<GlobalSettings>) => void
  forceVisible: boolean
}): React.JSX.Element | null {
  const { capability } = useChatPermissionSettings(settings)
  if (settings.nativeChatPermissionMode === undefined || capability !== 'unsupported') {
    return null
  }
  const entry = getChatPermissionSearchEntry()
  return (
    <SearchableSetting
      {...entry}
      id="chat-permissions"
      forceVisible={forceVisible}
      className="max-w-none"
    >
      <SettingsRow
        label={entry.title}
        description={entry.description}
        control={
          <NativeChatPermissionModePicker
            current={settings.nativeChatPermissionMode}
            modes={AGENT_CHAT_PERMISSION_MODES}
            onSelect={(mode) => updateSettings({ nativeChatPermissionMode: mode })}
          />
        }
      />
    </SearchableSetting>
  )
}
