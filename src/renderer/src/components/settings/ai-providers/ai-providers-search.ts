// Search entries of Settings › AI providers. Settings that moved here from Agents, AI Provider Accounts,
// Appearance and Chat UI keep the words they were found by, and open the page that holds them now.
import { translate } from '@/i18n/i18n'
import { createLocalizedCatalog } from '@/i18n/localized-catalog'
import { AI_PROVIDERS } from '../../../../../shared/ai-providers/ai-provider-catalog'
import { getAccountsClaudeSearchEntries } from '../accounts/accounts-claude-search'
import { getAccountsCopilotSearchEntries } from '../accounts/accounts-copilot-search'
import { getAccountsDeepSeekSearchEntries } from '../accounts/accounts-deepseek-search'
import { getAccountsGeminiSearchEntries } from '../accounts/accounts-gemini-search'
import {
  getAccountsAntigravitySearchEntries,
  getAccountsCodexSearchEntries,
  getAccountsCursorSearchEntries,
  getAccountsGrokSearchEntries,
  getAccountsLocationSearchEntries,
  getAccountsMiniMaxSearchEntries,
  getAccountsOpencodeSearchEntries,
  getAccountsZcodePlanSearchEntries
} from '../accounts/accounts-search'
import { getAgentsPaneSearchEntries, AGENT_PERMISSIONS_SECTION_ID } from '../agents/agents-search'
import { getAgentCacheTimerSearchEntries } from '../agents/behavior/agent-cache-timer-search'
import { getAgentSettingsRowId } from '../agents/agent-settings-navigation'
import { getStatusBarToggles } from '../appearance/appearance-status-bar-search'
import { getStatusBarUsageFormatEntry } from '../appearance/appearance-status-bar-usage-format-search'
import {
  getUsagePercentageDisplayEntry,
  USAGE_PERCENTAGE_DISPLAY_SETTING_ID
} from '../appearance/appearance-usage-percentage-search'
import { getChatPermissionSearchEntry } from '../chat/chat-permission-search'
import type { SettingsSearchEntry } from '../search/settings-search'
import {
  AI_PROVIDERS_SETTINGS_SECTION_ID,
  CLAUDE_OPTIONS_SETTING_ID,
  aiProviderUsageTargetId
} from './ai-provider-sub-page'

const openingAt = (
  targetSectionId: string,
  entries: readonly SettingsSearchEntry[]
): SettingsSearchEntry[] => entries.map((entry) => ({ ...entry, targetSectionId }))

const getMovedEntries = createLocalizedCatalog((): SettingsSearchEntry[] => [
  ...AI_PROVIDERS.map(({ id, name, agents }) => ({
    title: name,
    targetSectionId: getAgentSettingsRowId(id),
    keywords: [...agents]
  })),
  ...openingAt(CLAUDE_OPTIONS_SETTING_ID, getAgentCacheTimerSearchEntries()),
  ...openingAt('accounts-runtime', getAccountsLocationSearchEntries()),
  ...openingAt('accounts-claude', getAccountsClaudeSearchEntries()),
  ...getAccountsCodexSearchEntries(),
  ...openingAt('accounts-opencode-go', getAccountsOpencodeSearchEntries()),
  ...getAccountsMiniMaxSearchEntries(),
  ...getAccountsGrokSearchEntries(),
  ...getAccountsAntigravitySearchEntries(),
  ...openingAt('accounts-gemini', getAccountsGeminiSearchEntries()),
  ...getAccountsCursorSearchEntries(),
  ...getAccountsCopilotSearchEntries(),
  ...openingAt('accounts-zcode', getAccountsZcodePlanSearchEntries()),
  ...getAccountsDeepSeekSearchEntries(),
  ...openingAt(USAGE_PERCENTAGE_DISPLAY_SETTING_ID, [
    getUsagePercentageDisplayEntry(),
    getStatusBarUsageFormatEntry()
  ]),
  ...getStatusBarToggles().flatMap(({ id, title, description, keywords }) => {
    const provider = AI_PROVIDERS.find(({ usage }) => usage === id)
    return provider
      ? [{ title, description, keywords, targetSectionId: aiProviderUsageTargetId(provider.id) }]
      : []
  }),
  {
    title: translate('auto.hooks.useSettingsNavigationMetadata.f70ac54d38', 'AI Provider Accounts'),
    targetSectionId: AI_PROVIDERS_SETTINGS_SECTION_ID
  },
  {
    title: translate('settings.chat.launch.agents', 'Default launch mode per agent'),
    targetSectionId: AI_PROVIDERS_SETTINGS_SECTION_ID
  }
])

export function getAiProvidersSearchEntries(
  options: Parameters<typeof getAgentsPaneSearchEntries>[0] & { typedChatPermissions?: boolean }
): SettingsSearchEntry[] {
  return [
    ...getAgentsPaneSearchEntries(options),
    ...(options.typedChatPermissions
      ? openingAt(AGENT_PERMISSIONS_SECTION_ID, [getChatPermissionSearchEntry(true)])
      : []),
    ...getMovedEntries()
  ]
}
