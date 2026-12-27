import type { SettingsSearchEntry } from '../search/settings-search'
import { createLocalizedCatalog } from '@/i18n/localized-catalog'
import { translate } from '@/i18n/i18n'
import { translateSearchKeyword } from '../search/settings-search-keywords'

export const getUserAvatarEntries = createLocalizedCatalog((): SettingsSearchEntry[] => [
  {
    title: translate('settings.appearance.userAvatar.title', 'Your picture'),
    description: translate(
      'settings.appearance.userAvatar.description',
      'Shown beside your messages in group chats, here and on your phone.'
    ),
    keywords: [
      ...translateSearchKeyword('settings.appearance.userAvatar.avatarKeyword', 'avatar'),
      ...translateSearchKeyword('settings.appearance.userAvatar.photoKeyword', 'profile photo')
    ]
  }
])
