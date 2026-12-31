import { translate } from '@/i18n/i18n'
import type { SettingsSearchEntry } from '../../search/settings-search'
import { translateSearchKeyword } from '../../search/settings-search-keywords'

/** The headings of the page's own sections, with what each explains under it. */
export function cleanupOverviewSearchParts(keywords: string[]) {
  return {
    needsYou: {
      title: translate('cleanupPage.needsYou.title', 'Needs you'),
      description: translate(
        'cleanupPage.needsYou.description',
        'Work found nowhere else, or a question of yours to answer. None of it is deleted by itself.'
      ),
      keywords: [
        ...keywords,
        ...translateSearchKeyword('components.settings.workspaceCleanup.search.groups', 'groups')
      ]
    },
    inProgress: {
      title: translate('cleanupPage.inProgress.title', 'In progress'),
      description: translate(
        'cleanupPage.inProgress.description',
        'Groups still open. One is archived after its days without activity.'
      ),
      keywords: [
        ...keywords,
        ...translateSearchKeyword('components.settings.workspaceCleanup.search.groups', 'groups')
      ]
    },
    archived: {
      title: translate('cleanupPage.archived.title', 'Archived'),
      description: translate(
        'cleanupPage.archived.description',
        'Chats, to-dos and code are all still here.'
      ),
      keywords: [
        ...keywords,
        ...translateSearchKeyword('components.settings.workspaceCleanup.search.archive', 'archive')
      ]
    },
    otherTools: {
      title: translate('cleanupPage.otherTools.title', 'Made by other tools'),
      description: translate(
        'cleanupPage.otherTools.description',
        'Worktrees that Codex, Claude Code and the like made. Squad never deletes them by itself.'
      ),
      keywords: [
        ...keywords,
        ...translateSearchKeyword(
          'components.settings.workspaceCleanup.search.worktrees',
          'worktrees'
        )
      ]
    },
    looseBranches: {
      title: translate('cleanupPage.looseBranches.title', 'Branches on their own'),
      description: translate(
        'cleanupPage.looseBranches.description',
        'Branches no worktree uses. Squad never deletes them by itself.'
      ),
      keywords: [
        ...keywords,
        ...translateSearchKeyword(
          'components.settings.workspaceCleanup.search.branches',
          'branches'
        )
      ]
    }
  } satisfies Record<string, SettingsSearchEntry>
}
