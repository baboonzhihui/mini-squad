import { describe, expect, it } from 'vitest'
import { indexHiddenProjects } from '../../project/catalog/hidden-projects'
import type { Repo } from '../../repository/repo-types'
import type { Worktree } from '../../worktree/types'
import { getEmptyProjectPlaceholderRepoIds } from './empty-project-placeholder-repos'

function makeRepo(id: string, extra: Partial<Repo> = {}): Repo {
  return {
    id,
    path: `/repos/${id}`,
    displayName: id,
    badgeColor: '#6366f1',
    addedAt: 0,
    ...extra
  }
}

function makeWorktree(id: string, repoId: string, extra: Partial<Worktree> = {}): Worktree {
  return {
    id,
    repoId,
    path: `/repos/${repoId}/${id}`,
    branch: 'refs/heads/main',
    head: '0123456789abcdef0123456789abcdef01234567',
    isBare: false,
    isMainWorktree: false,
    displayName: id,
    comment: '',
    linkedIssue: null,
    linkedPR: null,
    linkedLinearIssue: null,
    isArchived: false,
    isUnread: false,
    isPinned: false,
    sortOrder: 0,
    lastActivityAt: 0,
    ...extra
  }
}

describe('getEmptyProjectPlaceholderRepoIds', () => {
  it('keeps git main-only, folder root-only, and bot-group repos visible while respecting filters and hidden projects', () => {
    const gitMainOnly = makeRepo('git-main', { kind: 'git' })
    const folderRootOnly = makeRepo('folder-root', { kind: 'folder' })
    const withBotGroup = makeRepo('bot-group-repo', { kind: 'git' })
    const archivedOnly = makeRepo('archived-only', { kind: 'git' })
    const withVisibleFeature = makeRepo('visible-feature', { kind: 'git' })
    const filteredOut = makeRepo('filtered-out', { kind: 'git' })
    const hiddenRepo = makeRepo('hidden-repo', { kind: 'git', hiddenAt: 1 })
    const repos = [
      gitMainOnly,
      folderRootOnly,
      withBotGroup,
      archivedOnly,
      withVisibleFeature,
      filteredOut,
      hiddenRepo
    ]
    const visibleFeatureWt = makeWorktree('feat-1', 'visible-feature', {
      branch: 'refs/heads/feat-1'
    })
    const result = getEmptyProjectPlaceholderRepoIds({
      groupBy: 'repo',
      repos,
      worktreesByRepo: {
        'git-main': [makeWorktree('main-1', 'git-main', { isMainWorktree: true })],
        'folder-root': [
          makeWorktree('root-1', 'folder-root', {
            isMainWorktree: true,
            branch: '',
            head: ''
          })
        ],
        'bot-group-repo': [
          makeWorktree('feat-hidden', 'bot-group-repo', { branch: 'refs/heads/feat-hidden' })
        ],
        'archived-only': [
          makeWorktree('feat-archived', 'archived-only', {
            branch: 'refs/heads/feat-archived',
            isArchived: true
          })
        ],
        'visible-feature': [visibleFeatureWt],
        'filtered-out': [],
        'hidden-repo': []
      },
      visibleWorktrees: [visibleFeatureWt],
      filterRepoIds: [
        'git-main',
        'folder-root',
        'bot-group-repo',
        'archived-only',
        'visible-feature',
        'hidden-repo'
      ],
      hiddenProjects: indexHiddenProjects(repos, 'local'),
      botGroupRepoIds: new Set(['bot-group-repo'])
    })

    expect([...result]).toEqual(['git-main', 'folder-root', 'bot-group-repo', 'archived-only'])
  })
})
