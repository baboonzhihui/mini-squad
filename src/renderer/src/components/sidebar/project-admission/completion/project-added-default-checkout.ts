import { useAppStore } from '@/store/index'
import { track } from '@/diagnostics/telemetry/telemetry'
import type { AddRepoDefaultCheckoutHandoffSource } from '../../../../../../shared/telemetry/schemas/telemetry-property-schemas'
import type { Worktree } from '../../../../../../shared/worktree/types'
import { markOnboardingProjectAdded } from '@/components/onboarding/onboarding-project-checklist'
import { finalizeImportedRepoAfterSkip } from './add-repo-skip-finalization'
import type { ExecutionHostId } from '../../../../../../shared/execution-host/execution-host'

export function getProjectDefaultCheckout(worktrees: readonly Worktree[]): Worktree | null {
  return worktrees.find((worktree) => worktree.isMainWorktree) ?? null
}

export async function openProjectDefaultCheckout({
  repoId,
  source
}: {
  repoId: string
  source: AddRepoDefaultCheckoutHandoffSource
  selectedPath?: string
  executionHostId?: ExecutionHostId
}): Promise<void> {
  // Adding a project leaves it as an empty directory without auto-opening main or a terminal.
  track('add_repo_default_checkout_handoff', {
    source,
    result: 'revealed_project',
    reason: 'no_default_checkout'
  })
  finalizeImportedRepoAfterSkip(useAppStore.getState(), repoId)
}

export async function finishProjectAddWithDefaultCheckout({
  repoId,
  source,
  selectedPath,
  closeModal,
  executionHostId
}: {
  repoId: string
  source: AddRepoDefaultCheckoutHandoffSource
  selectedPath?: string
  closeModal: () => void
  executionHostId?: ExecutionHostId
}): Promise<void> {
  await markOnboardingProjectAdded('addedRepo')
  closeModal()
  await openProjectDefaultCheckout({
    repoId,
    source,
    selectedPath,
    executionHostId
  })
}
