// @vitest-environment happy-dom

import type React from 'react'
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { ConfirmationDialogContext } from '@/components/dismiss/confirmation/confirmation-dialog-context'
import { TooltipProvider } from '@/components/ui/tooltip'
import { useAppStore } from '@/store'
import { TEST_REPO } from '@/store/repos/repo.test-fixture'
import { makeWorktree } from '@/store/slices/worktrees/worktree.test-fixture'
import WorktreeContextMenu from './WorktreeContextMenu'

const declineConfirmation = async (): Promise<boolean> => false

beforeAll(async () => {
  await import('./WorktreeContextMenuPopup')
})

afterEach(() => {
  cleanup()
  useAppStore.setState(useAppStore.getInitialState(), true)
})

function renderMenu(ui: React.ReactElement): void {
  render(
    <ConfirmationDialogContext.Provider value={declineConfirmation}>
      <TooltipProvider>{ui}</TooltipProvider>
    </ConfirmationDialogContext.Provider>
  )
}

describe('WorktreeContextMenu Archive action', () => {
  it('replaces Move to Status with Archive and archives the selected worktree', async () => {
    const updateWorktreeMeta = vi.fn(async () => ({ ok: true as const }))
    const target = makeWorktree({
      id: `${TEST_REPO.id}::/feature`,
      repoId: TEST_REPO.id,
      displayName: 'Feature Branch'
    })
    useAppStore.setState({
      repos: [TEST_REPO],
      worktreesByRepo: { [TEST_REPO.id]: [target] },
      updateWorktreeMeta
    })

    renderMenu(
      <WorktreeContextMenu worktree={target}>
        <div>Feature Branch</div>
      </WorktreeContextMenu>
    )

    fireEvent.contextMenu(screen.getByText('Feature Branch'))
    await screen.findByRole('menu')
    expect(screen.queryByText('Move to Status')).toBeNull()
    expect(screen.queryByText('Move Statuses To')).toBeNull()
    const archiveItem = screen.getByRole('menuitem', { name: 'Archive' })
    fireEvent.pointerDown(archiveItem, { button: 0 })
    fireEvent.click(archiveItem)

    await waitFor(() =>
      expect(updateWorktreeMeta).toHaveBeenCalledWith(
        target.id,
        { isArchived: true },
        { executionHostId: 'local' }
      )
    )
  })

  it('archives multiple selected worktrees together', async () => {
    const updateWorktreeMeta = vi.fn(async () => ({ ok: true as const }))
    const first = makeWorktree({
      id: `${TEST_REPO.id}::/one`,
      repoId: TEST_REPO.id,
      displayName: 'One'
    })
    const second = makeWorktree({
      id: `${TEST_REPO.id}::/two`,
      repoId: TEST_REPO.id,
      displayName: 'Two'
    })
    useAppStore.setState({
      repos: [TEST_REPO],
      worktreesByRepo: { [TEST_REPO.id]: [first, second] },
      updateWorktreeMeta
    })

    renderMenu(
      <WorktreeContextMenu worktree={first} selectedWorktrees={[first, second]}>
        <div>Multi Target</div>
      </WorktreeContextMenu>
    )

    fireEvent.contextMenu(screen.getByText('Multi Target'))
    await screen.findByRole('menu')
    const archiveItem = screen.getByRole('menuitem', { name: 'Archive 2 Workspaces' })
    fireEvent.pointerDown(archiveItem, { button: 0 })
    fireEvent.click(archiveItem)

    await waitFor(() => {
      expect(updateWorktreeMeta).toHaveBeenCalledWith(
        first.id,
        { isArchived: true },
        { executionHostId: 'local' }
      )
      expect(updateWorktreeMeta).toHaveBeenCalledWith(
        second.id,
        { isArchived: true },
        { executionHostId: 'local' }
      )
    })
  })
})
