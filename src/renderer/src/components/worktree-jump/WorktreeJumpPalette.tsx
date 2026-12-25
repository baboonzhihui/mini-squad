import { Suspense, useCallback, useEffect, useMemo, useState } from 'react'
import { lazyWithRetry } from '@/app-shell/startup/lazy-with-retry'
import { createTerminalQuickCommandDraft } from '@/components/terminal-quick-commands/terminal-quick-command-dialog-draft'
import { useAppStore } from '@/store/index'
import { createWorktreePaletteRequestGuard } from '@/lib/workspace/search/worktrees/worktree-palette-create-action'
import { PALETTE_CLOSE_LINGER_MS } from './worktree-jump-palette-model'
import { WorktreeJumpPaletteSurface } from './worktree-jump-palette-surface'
import { useWorktreeJumpPaletteController } from './use-worktree-jump-palette-controller'
import { useResultsReadyAfterOpeningPaint } from './state/use-results-ready-after-opening-paint'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'
import type { TerminalQuickCommand } from '../../../../shared/terminal/quick-commands/terminal-quick-command-types'

const TerminalQuickCommandEditorDialog = lazyWithRetry(() =>
  import('@/components/terminal-pane/quick-commands/TerminalQuickCommandEditorDialog').then(
    (module) => ({ default: module.TerminalQuickCommandEditorDialog })
  )
)

export default function WorktreeJumpPalette(): React.JSX.Element | null {
  const visible = useAppStore((state) => state.activeModal === 'worktree-palette')
  const [lingering, setLingering] = useState(visible)
  useEffect(() => {
    if (visible) {
      setLingering(true)
      return
    }
    const timer = window.setTimeout(() => setLingering(false), PALETTE_CLOSE_LINGER_MS)
    return () => window.clearTimeout(timer)
  }, [visible])
  // Reopening must invalidate a pending create lookup from the previous content mount.
  const createLookupGuard = useMemo(() => createWorktreePaletteRequestGuard(), [])

  // Held here because the palette's content unmounts once it closes, while the editor stays open.
  const [quickCommandDraft, setQuickCommandDraft] = useState<TerminalQuickCommand | null>(null)
  const addQuickCommand = useCallback(() => {
    const { activeRepoId, repos } = useAppStore.getState()
    setQuickCommandDraft(
      createTerminalQuickCommandDraft(
        activeRepoId && repos.some((repo) => repo.id === activeRepoId)
          ? { type: 'repo', repoId: activeRepoId }
          : { type: 'global' }
      )
    )
  }, [])

  return (
    <>
      {visible || lingering ? (
        <WorktreeJumpPaletteContent
          visible={visible}
          lingering={lingering}
          createLookupGuard={createLookupGuard}
          onAddQuickCommand={addQuickCommand}
        />
      ) : null}
      {quickCommandDraft ? (
        <Suspense fallback={null}>
          <TerminalQuickCommandEditorDialog
            command={quickCommandDraft}
            hostId={LOCAL_EXECUTION_HOST_ID}
            defaultAdvancedOpen
            onOpenChange={(open) => !open && setQuickCommandDraft(null)}
            onSave={(command) =>
              useAppStore.getState().upsertTerminalQuickCommand(LOCAL_EXECUTION_HOST_ID, command)
            }
          />
        </Suspense>
      ) : null}
    </>
  )
}

function WorktreeJumpPaletteContent({
  visible,
  lingering,
  createLookupGuard,
  onAddQuickCommand
}: {
  visible: boolean
  lingering: boolean
  createLookupGuard: ReturnType<typeof createWorktreePaletteRequestGuard>
  onAddQuickCommand: () => void
}): React.JSX.Element {
  const { resultsReady, revealResultsNow } = useResultsReadyAfterOpeningPaint(visible)
  const controller = useWorktreeJumpPaletteController({
    visible,
    lingering,
    resultsReady,
    revealResultsNow,
    createLookupGuard,
    onAddQuickCommand
  })
  return (
    <WorktreeJumpPaletteSurface
      controller={controller}
      resultsReady={resultsReady}
      revealResultsNow={revealResultsNow}
    />
  )
}
