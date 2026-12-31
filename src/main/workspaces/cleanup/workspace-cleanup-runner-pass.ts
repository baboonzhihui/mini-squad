import { errorMessage } from '../../../shared/errors/error-message'
import type { WorkspaceCleanupRules } from '../../../shared/workspace-cleanup/workspace-cleanup-policy'
import type {
  WorkspaceCleanupRunRow,
  WorkspaceCleanupRunTrigger
} from '../../../shared/workspace-cleanup/workspace-cleanup-run'
import type { RuntimeStore } from '../../runtime/construction/runtime-store-contract'
import type { OrcaRuntimeService } from '../../runtime/orca-runtime'
import type { WorkspaceCleanupGitEvidencePass } from '../../ipc/workspace-cleanup/workspace-cleanup-git-evidence-reuse'
import { WorkspaceCleanupScanCancelledError } from '../../ipc/workspace-cleanup/workspace-cleanup-scan-primitives'
import { runWithGitCause } from '../../observability/git-operation-cause'
import {
  createPassBotAutomationIndex,
  type BotAutomationIndex
} from './workspace-cleanup-bot-automation-index'
import {
  partitionDecidedWorkspaceCleanups,
  type DecidedCleanupWorkspace
} from './workspace-cleanup-enabled-rules'
import type { WorkspaceCleanupProgress } from './workspace-cleanup-progress'
import { measureRemovalSizes } from './workspace-cleanup-removal-sizes'
import { removeWorkspacesForCleanup } from './workspace-cleanup-removal-step'

export const RUNNER_GIT_CAUSE = {
  family: 'cleanup',
  reason: 'cleanup-runner',
  cache: 'uncached'
} as const

export async function runWorkspaceCleanupRemovals(args: {
  runtime: OrcaRuntimeService
  store: RuntimeStore
  progress: WorkspaceCleanupProgress
  trigger: WorkspaceCleanupRunTrigger
  startedAt: number
  hasEnabledRules: boolean
  globalRules: () => WorkspaceCleanupRules
  evaluate: (
    globalRules: WorkspaceCleanupRules,
    now: number,
    readAutomationIndex?: () => BotAutomationIndex,
    gitEvidenceReuse?: WorkspaceCleanupGitEvidencePass
  ) => Promise<DecidedCleanupWorkspace[]>
  signal: AbortSignal
}): Promise<{ rows: WorkspaceCleanupRunRow[]; error: string | undefined }> {
  const rows: WorkspaceCleanupRunRow[] = []
  let error: string | undefined
  const passAutomationIndex = createPassBotAutomationIndex(args.store, args.runtime)
  try {
    const pass = await args.progress.beginPass(args.trigger, args.startedAt)
    // With no rule on every workspace is kept unwatched, so skip the Git reads behind that verdict.
    const decided = args.hasEnabledRules
      ? await args.evaluate(args.globalRules(), args.startedAt, passAutomationIndex.read, pass)
      : []
    const { keptRows, keptIds, removals } = partitionDecidedWorkspaceCleanups(decided)
    rows.push(...keptRows)
    pass.commit(keptIds)
    await measureRemovalSizes(removals, args.signal)
    // Nested checkouts first, so a parent's removal never sweeps a child it did not re-check.
    removals.sort((a, b) => b.ref.path.length - a.ref.path.length)
    const removalResults = await runWithGitCause(RUNNER_GIT_CAUSE, undefined, () =>
      removeWorkspacesForCleanup({
        runtime: args.runtime,
        store: args.store,
        globalRules: args.globalRules,
        removals,
        now: () => Date.now(),
        readAutomationIndex: passAutomationIndex.read,
        signal: args.signal
      })
    )
    for (const { ref, reason, outcome } of removalResults) {
      rows.push({ ...ref, reason, ...outcome })
    }
  } catch (cause) {
    if (!(cause instanceof WorkspaceCleanupScanCancelledError && args.signal.aborted)) {
      error = errorMessage(cause)
    }
  } finally {
    passAutomationIndex.dispose()
  }
  return { rows, error }
}
