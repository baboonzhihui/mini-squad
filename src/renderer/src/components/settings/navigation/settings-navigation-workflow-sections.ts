import { getBrowserPaneCombinedSearchEntries } from '@/components/settings/browser/browser-pane-search'
import { getCommitMessageAiPaneSearchEntries } from '@/components/settings/source-control/commit-message-ai-search'
import { getGitProviderApiBudgetSearchEntries } from '@/components/settings/source-control/git-provider-api-budget-search'
import { getGitPaneSearchEntries } from '@/components/settings/source-control/git-search'
import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import type { SettingsNavSection } from '@/components/settings/navigation/settings-navigation-types'
import { GitBranch, Globe, SquareTerminal } from 'lucide-react'
import type { SettingsNavigationBuildOptions } from './settings-navigation-build-options'

export function buildWorkflowSettingsSections(
  { isWebClient }: SettingsNavigationBuildOptions,
  terminalPaneSearchEntries: SettingsNavSection['searchEntries'],
  t: Translate = translate
): SettingsNavSection[] {
  return [
    {
      id: 'git',
      title: t('auto.hooks.useSettingsNavigationMetadata.09607cb0fe', 'Git & Source Control'),
      description: t(
        'auto.hooks.useSettingsNavigationMetadata.ab4b21b58e',
        'Branch naming, base refs, and Git AI Author.'
      ),
      icon: GitBranch,
      // Git AI Author lives inside Git, so search metadata covers both surfaces.
      searchEntries: [
        ...getGitPaneSearchEntries(),
        ...getCommitMessageAiPaneSearchEntries(),
        ...getGitProviderApiBudgetSearchEntries()
      ],
      group: 'development'
    },
    {
      id: 'terminal',
      title: t('auto.hooks.useSettingsNavigationMetadata.a9fb10afca', 'Terminal'),
      description: t(
        'auto.hooks.useSettingsNavigationMetadata.c33bfd664c',
        'Shells, renderer, sessions, and terminal behavior.'
      ),
      icon: SquareTerminal,
      searchEntries: terminalPaneSearchEntries,
      group: 'development'
    },
    ...(isWebClient
      ? []
      : [
          {
            id: 'browser',
            title: t('auto.hooks.useSettingsNavigationMetadata.8c197f74a1', 'Browser'),
            description: t(
              'auto.hooks.useSettingsNavigationMetadata.e815fd01bd',
              'Home page, link routing, and session cookies.'
            ),
            icon: Globe,
            searchEntries: getBrowserPaneCombinedSearchEntries(),
            group: 'development'
          }
        ])
  ]
}
