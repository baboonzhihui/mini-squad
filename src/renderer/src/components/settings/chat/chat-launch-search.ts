import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import type { SettingsSearchEntry } from '../search/settings-search'
import { translateSearchKeyword } from '../search/settings-search-keywords'

export const CHAT_LAUNCH_DEFAULT_SECTION_ID = 'chat-launch-default'

export function getChatLaunchSearchEntries(t: Translate = translate): [SettingsSearchEntry] {
  return [
    {
      targetSectionId: CHAT_LAUNCH_DEFAULT_SECTION_ID,
      title: t('settings.chat.launch.toggle', 'Use Chat UI by default'),
      keywords: [
        ...translateSearchKeyword('settings.appearance.chat.title', 'Chat UI', undefined, t),
        ...translateSearchKeyword('settings.chat.providers.searchCli', 'CLI', undefined, t),
        ...translateSearchKeyword(
          'settings.chat.providers.searchTerminal',
          'terminal',
          undefined,
          t
        )
      ]
    }
  ]
}
