// Makes a group's new copy ready to work in: the local files its project lists, then its setup script.
import type { Repo } from '../../shared/repository/repo-types'
import type { BotGroupCopySetup } from '../../shared/bots/bot-group-code'
import { composeWorktreeId } from '../../shared/worktree/id'
import { errorMessage } from '../../shared/errors/error-message'
import { scopeHooksToRepoKind } from '../../shared/folder-workspaces/folder-workspace-hooks'
import { materializeWorktreeContentPaths } from '../runtime/workspaces/creation/runtime-local-worktree-materialization'
import { checkCreatedWorktreeSetupTrust } from '../workspace-hooks/created-worktree-setup-trust'
import {
  getEffectiveHooksFromConfig,
  readUnattendedSetupTrustContext,
  resolveUnattendedSetupLaunch
} from '../workspace-hooks/effective-hook-config'
import { loadHooksAsync, runHook } from '../workspace-hooks/hooks'
import { getLocalProjectWorktreeGitOptions } from '../workspaces/execution-host/project-runtime-git-options'
import type { BotGroupRuntime } from './bot-group-runtime'

/** Installing a large project's dependencies from nothing. */
const SETUP_TIMEOUT_MS = 30 * 60_000
const DETAIL_MAX = 600

const running = new WeakMap<BotGroupRuntime, Map<string, Promise<void>>>()

function setupsOf(groups: BotGroupRuntime): Map<string, Promise<void>> {
  let setups = running.get(groups)
  if (!setups) {
    setups = new Map()
    running.set(groups, setups)
  }
  return setups
}

export function setGroupCopySetup(
  groups: BotGroupRuntime,
  groupId: string,
  path: string,
  setup: BotGroupCopySetup
): void {
  groups.code.update(groupId, (code) =>
    code.copy?.path === path ? { ...code, copy: { ...code.copy, setup } } : code
  )
  groups.changed()
}

/** Ends with the setup under way; at once when none is. */
export function groupCopySetupDone(groups: BotGroupRuntime, groupId: string): Promise<void> {
  return setupsOf(groups).get(groupId) ?? Promise.resolve()
}

/** Starts it, or joins the one under way. One a restart cut short starts again. */
export function prepareGroupCopy(
  groups: BotGroupRuntime,
  groupId: string,
  repo: Repo,
  path: string
): Promise<void> {
  const setups = setupsOf(groups)
  const started = setups.get(groupId)
  if (started) {
    return started
  }
  const set = (setup: BotGroupCopySetup) => setGroupCopySetup(groups, groupId, path, setup)
  const work = prepare(groups, repo, path, set)
    .catch((error: unknown) => set({ state: 'failed', detail: errorMessage(error) }))
    .finally(() => setups.delete(groupId))
  setups.set(groupId, work)
  return work
}

async function prepare(
  groups: BotGroupRuntime,
  repo: Repo,
  path: string,
  set: (setup: BotGroupCopySetup) => void
): Promise<void> {
  const { runtime } = groups
  const gitOptions = getLocalProjectWorktreeGitOptions(runtime.requireStore(), repo)
  const { includeCopyWarning } = await materializeWorktreeContentPaths(repo, path, gitOptions, {
    time: (_phase, work) => work()
  })
  const yaml = scopeHooksToRepoKind(repo, await loadHooksAsync(path))
  const hooks = getEffectiveHooksFromConfig(repo, yaml)
  if (!hooks?.scripts.setup) {
    set({ state: 'none', ...(includeCopyWarning ? { detail: includeCopyWarning } : {}) })
    return
  }
  // Nobody is here to approve a script the project brings along, so only an approved one runs.
  const launch = resolveUnattendedSetupLaunch(
    repo,
    undefined,
    readUnattendedSetupTrustContext(runtime)
  )
  if (
    launch.decision === 'skip' ||
    checkCreatedWorktreeSetupTrust(repo, yaml, launch.decision, launch)
  ) {
    set({ state: 'skipped' })
    return
  }
  set({ state: 'running' })
  const result = await runHook('setup', path, repo, path, gitOptions, {
    identity: { worktreeId: composeWorktreeId(repo.id, path), workspacePath: path },
    timeoutMs: SETUP_TIMEOUT_MS,
    hooks
  })
  set(
    result.success
      ? { state: 'ready' }
      : { state: 'failed', detail: result.output.trim().slice(-DETAIL_MAX) }
  )
}
