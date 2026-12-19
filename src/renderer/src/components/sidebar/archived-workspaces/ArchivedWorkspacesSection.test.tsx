// @vitest-environment happy-dom

import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useAppStore } from '@/store'
import { makeFolderWorkspace } from '@/store/folder-workspaces/folder-workspace.test-fixture'
import { TEST_REPO } from '@/store/repos/repo.test-fixture'
import { makeWorktree } from '@/store/slices/worktrees/worktree.test-fixture'
import type { ProjectGroup } from '../../../../../shared/project/groups/project-group-types'
import { selectArchivedWorkspaceItems } from './archived-workspace-list'
import ArchivedWorkspacesSection from './ArchivedWorkspacesSection'
import { setWorkspacesArchived } from './set-workspace-archived'

afterEach(() => {
  cleanup()
  useAppStore.setState(useAppStore.getInitialState(), true)
})

function makeProjectGroup(id: string, name: string): ProjectGroup {
  return {
    id,
    name,
    parentPath: null,
    parentGroupId: null,
    createdFrom: 'manual',
    tabOrder: 0,
    isCollapsed: false,
    color: null,
    createdAt: 0,
    updatedAt: 0
  }
}

describe('ArchivedWorkspacesSection', () => {
  it('filters archived items to eligible non-bot, non-removed, visible-project workspaces', () => {
    const hiddenRepo = { ...TEST_REPO, id: 'hidden-repo', displayName: 'Hidden', hiddenAt: 100 }
    const group = makeProjectGroup('g1', 'Client Docs')
    const archivedWt = makeWorktree({
      id: `${TEST_REPO.id}::/arch`,
      repoId: TEST_REPO.id,
      displayName: 'Archived WT',
      isArchived: true,
      lastActivityAt: 200
    })
    const activeWt = makeWorktree({
      id: `${TEST_REPO.id}::/active`,
      repoId: TEST_REPO.id,
      displayName: 'Active WT',
      isArchived: false
    })
    const botWt = makeWorktree({
      id: `${TEST_REPO.id}::/bot`,
      repoId: TEST_REPO.id,
      displayName: 'Bot WT',
      isArchived: true,
      botOwner: { installationId: 'inst-1', botId: 'bot-1', how: 'created' }
    })
    const hiddenRepoWt = makeWorktree({
      id: 'hidden-repo::/arch',
      repoId: 'hidden-repo',
      displayName: 'Hidden Repo WT',
      isArchived: true
    })
    const retiredWt = makeWorktree({
      id: `${TEST_REPO.id}::/retired`,
      repoId: TEST_REPO.id,
      displayName: 'Retired WT',
      isArchived: true,
      removing: true,
      removalRecorded: true
    })
    const archivedFolder = makeFolderWorkspace({
      id: 'f-arch',
      projectGroupId: 'g1',
      name: 'Archived Folder',
      isArchived: true,
      lastActivityAt: 150
    })
    const botFolder = makeFolderWorkspace({
      id: 'f-bot',
      projectGroupId: 'g1',
      name: 'Bot Folder',
      isArchived: true,
      botOwner: { installationId: 'inst-1', botId: 'bot-1', how: 'created' }
    })

    const items = selectArchivedWorkspaceItems({
      repos: [TEST_REPO, hiddenRepo],
      worktreesByRepo: {
        [TEST_REPO.id]: [archivedWt, activeWt, botWt, retiredWt],
        'hidden-repo': [hiddenRepoWt]
      },
      folderWorkspaces: [archivedFolder, botFolder],
      projectGroups: [group]
    })

    expect(items.map((item) => item.name)).toEqual(['Archived WT', 'Archived Folder'])
  })

  it('expands the Archived directory and restores an archived workspace', async () => {
    const updateWorktreeMeta = vi.fn(async () => ({ ok: true as const }))
    const archivedWt = makeWorktree({
      id: `${TEST_REPO.id}::/arch`,
      repoId: TEST_REPO.id,
      displayName: 'Old Feature',
      isArchived: true,
      lastActivityAt: 100
    })
    useAppStore.setState({
      repos: [TEST_REPO],
      worktreesByRepo: { [TEST_REPO.id]: [archivedWt] },
      updateWorktreeMeta
    })

    render(<ArchivedWorkspacesSection />)
    const toggle = await screen.findByRole('button', { name: 'Archived (1)' })
    fireEvent.click(toggle)
    const restoreButton = await screen.findByRole('button', { name: 'Restore Old Feature' })
    fireEvent.click(restoreButton)

    await waitFor(() =>
      expect(updateWorktreeMeta).toHaveBeenCalledWith(
        archivedWt.id,
        { isArchived: false },
        { executionHostId: 'local' }
      )
    )
  })

  it('clears activeWorktreeId when archiving the currently active workspace', async () => {
    const updateWorktreeMeta = vi.fn(async () => ({ ok: true as const }))
    const setActiveWorktree = vi.fn()
    const targetId = `${TEST_REPO.id}::/active`
    useAppStore.setState({
      activeWorktreeId: targetId,
      activeWorkspaceExecutionHostId: 'local',
      updateWorktreeMeta,
      setActiveWorktree
    })

    const ok = await setWorkspacesArchived(
      [{ id: targetId, hostId: 'local', name: 'Active', repoId: TEST_REPO.id }],
      true
    )

    expect(ok).toBe(true)
    expect(updateWorktreeMeta).toHaveBeenCalledWith(
      targetId,
      { isArchived: true },
      { executionHostId: 'local' }
    )
    expect(setActiveWorktree).toHaveBeenCalledWith(null)
  })
})
