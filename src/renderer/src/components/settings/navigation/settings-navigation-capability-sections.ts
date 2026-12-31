import { AI_PROVIDERS_SETTINGS_SECTION_ID } from '@/components/settings/ai-providers/ai-provider-sub-page'
import { getAiProvidersSearchEntries } from '@/components/settings/ai-providers/ai-providers-search'
import { getComputerUsePaneSearchEntries } from '@/components/settings/computer-use/computer-use-search'
import { getGeneralPaneSearchEntries } from '@/components/settings/general/general-search'
import { getMcpServersPaneSearchEntries } from '@/components/settings/mcp-servers/mcp-servers-search'
import { getMobileSettingsPaneSearchEntries } from '@/components/settings/mobile/mobile-settings-search'
import { getOrchestrationPaneSearchEntries } from '@/components/settings/orchestration/orchestration-search'
import { getWorkspaceCleanupSettingsSearchEntries } from '@/components/settings/workspace-cleanup/workspace-cleanup-settings-search'
import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import type { SettingsNavSection } from '@/components/settings/navigation/settings-navigation-types'
import {
  Boxes,
  BrushCleaning,
  MousePointerClick,
  Network,
  Plug,
  SlidersHorizontal,
  Smartphone
} from 'lucide-react'
import type { SettingsNavigationBuildOptions } from './settings-navigation-build-options'

export function buildCapabilitySettingsSections(
  {
    isLocalWindowsHost,
    isWebClient,
    mcpServersAvailable = false,
    typedChatPermissions
  }: SettingsNavigationBuildOptions,
  t: Translate = translate
): SettingsNavSection[] {
  const showDesktopOnlySettings = !isWebClient
  return [
    {
      id: AI_PROVIDERS_SETTINGS_SECTION_ID,
      title: t('settings.aiProviders.title', 'AI providers'),
      description: t(
        'settings.aiProviders.description',
        'Install the ones you use. Each one’s sign-in, launch settings and usage are on its page.'
      ),
      icon: Boxes,
      searchEntries: getAiProvidersSearchEntries({
        includeAgentAwake: !isWebClient,
        includeAgentChatChoice: !isWebClient,
        includeAgentRuntime: isLocalWindowsHost,
        includeAgentWorkspaceTrust: !isWebClient,
        includeDeleteAgentHistory: !isWebClient,
        includeCodexTerminalServerIsolation: !isWebClient,
        typedChatPermissions
      }),
      group: 'ai'
    },
    ...(mcpServersAvailable
      ? [
          {
            id: 'mcp-servers',
            title: t('settings.mcpServers.title', 'MCP servers'),
            description: t(
              'settings.mcpServers.description',
              'Servers your agents can use. Changes apply to new sessions.'
            ),
            icon: Plug,
            searchEntries: getMcpServersPaneSearchEntries(t),
            group: 'ai'
          }
        ]
      : []),
    {
      id: 'orchestration',
      title: t('auto.hooks.useSettingsNavigationMetadata.58a868e8e4', 'Orchestration'),
      description: t(
        'auto.hooks.useSettingsNavigationMetadata.cd50cec5d7',
        'Coordinate multiple coding agents through Squad.'
      ),
      icon: Network,
      searchEntries: getOrchestrationPaneSearchEntries({
        includeLocalRuntimeSettings: !isWebClient
      }),
      group: 'ai'
    },
    ...(showDesktopOnlySettings
      ? [
          {
            id: 'computer-use',
            title: t('auto.hooks.useSettingsNavigationMetadata.b35e92364b', 'Computer Use'),
            description: t(
              'auto.hooks.useSettingsNavigationMetadata.0059bd17f3',
              'Enable agents to control any app on your computer.'
            ),
            icon: MousePointerClick,
            searchEntries: getComputerUsePaneSearchEntries(),
            group: 'ai'
          }
        ]
      : [])
  ]
}

export function buildSetupSettingsSections(
  {
    isLocalWindowsHost,
    isWebClient,
    defaultWorktreeHostAvailable = false
  }: SettingsNavigationBuildOptions,
  t: Translate = translate
): SettingsNavSection[] {
  const showDesktopOnlySettings = !isWebClient
  return [
    {
      id: 'general',
      title: t('auto.hooks.useSettingsNavigationMetadata.13241992bd', 'General'),
      description: t(
        'auto.hooks.useSettingsNavigationMetadata.2cd4ea75da',
        'Workspace defaults, app setup, and maintenance.'
      ),
      icon: SlidersHorizontal,
      searchEntries: getGeneralPaneSearchEntries({
        includeProjectRuntime: isLocalWindowsHost,
        includeDefaultWorktreeHost: defaultWorktreeHostAvailable
      }),
      group: 'general'
    },
    ...(showDesktopOnlySettings
      ? [
          {
            id: 'workspace-cleanup',
            title: t('components.settings.workspaceCleanup.title', 'Archive and Cleanup'),
            description: t(
              'components.settings.workspaceCleanup.description',
              'See what is archived, what waits for you and what is left behind, and clean it up. Work found nowhere else is never deleted by itself.'
            ),
            icon: BrushCleaning,
            searchEntries: getWorkspaceCleanupSettingsSearchEntries(),
            group: 'development'
          }
        ]
      : []),
    ...(showDesktopOnlySettings
      ? [
          {
            id: 'mobile',
            title: t('auto.hooks.useSettingsNavigationMetadata.1cd25673df', 'Mobile'),
            description: t(
              'auto.hooks.useSettingsNavigationMetadata.95a1886d94',
              'Control terminals and agents from your phone over LAN.'
            ),
            icon: Smartphone,
            searchEntries: getMobileSettingsPaneSearchEntries(),
            group: 'system'
          }
        ]
      : [])
  ]
}
