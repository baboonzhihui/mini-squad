// The archive and cleanup page. Its owner alone: a bot, the manager included, can neither merge nor
// delete here. Every delete names what its owner was shown, and is refused when there is more.
import {
  SquadCleanupBranchParams,
  SquadCleanupCopyParams,
  SquadCleanupGroupsParams,
  SquadCleanupMergeCopyParams,
  SquadCleanupMergeGroupParams,
  SquadCleanupProjectParams,
  SquadCleanupWorktreeParams
} from '../../../../shared/rpc-contract/squad-cleanup-params'
import { BotFailureError } from '../../../../shared/bots/bot-failure-copy'
import {
  getRepoExecutionHostId,
  getRepoRoutingConnectionId,
  LOCAL_EXECUTION_HOST_ID
} from '../../../../shared/execution-host/execution-host'
import { isFolderRepo } from '../../../../shared/repository/repo-kind'
import type { CleanupMergeOutcome } from '../../../../shared/squad/cleanup-overview'
import type { Repo } from '../../../../shared/repository/repo-types'
import { areRuntimePathsEqual } from '../../../../shared/worktree/visibility/ownership'
import { readCleanupGroups } from '../../../bots/bot-group-cleanup-overview'
import { hasActiveBotGroupMembers } from '../../../bots/bot-group-cleanup-state'
import { mergeGroupForOwner } from '../../../bots/bot-group-merge'
import { runtimeBotGroups } from '../../../bots/bot-group-runtime'
import { projectLeftoverRemoval } from '../../../squad/project-leftover-removal'
import { readProjectLeftovers } from '../../../squad/project-leftovers'
import { sharedTempWorktreeManager } from '../../../squad/temp-worktree-manager'
import { git } from '../../../squad/temp-worktree-records'
import { defineMethod, InvalidArgumentError, type RpcContext } from '../core'
import { assertSquadOwner } from './squad-owner'

function projectOf({ runtime }: Pick<RpcContext, 'runtime'>, repoId: string): Repo {
  const repo = runtime.listRepos().find((entry) => entry.id === repoId)
  if (
    !repo ||
    isFolderRepo(repo) ||
    getRepoExecutionHostId(repo) !== LOCAL_EXECUTION_HOST_ID ||
    getRepoRoutingConnectionId(repo)
  ) {
    throw new InvalidArgumentError('repo_not_found')
  }
  return repo
}

/** A copy whose group is gone; a group's own goes only with its group. */
async function looseCopy(context: RpcContext, repo: Repo, path: string) {
  const live = new Set(
    runtimeBotGroups(context.runtime)
      .store.list()
      .map(({ id }) => id)
  )
  const handle = (await sharedTempWorktreeManager.list(repo.path)).find((entry) =>
    areRuntimePathsEqual(entry.worktreePath, path)
  )
  if (!handle || (handle.groupId && live.has(handle.groupId))) {
    throw new InvalidArgumentError('copy_not_found')
  }
  return handle
}

const OWNER_ONLY = { permission: 'workspace', share: 'not-shared' } as const

export const SQUAD_CLEANUP_METHODS = [
  defineMethod({
    name: 'squad.cleanup.groups',
    ...OWNER_ONLY,
    params: SquadCleanupGroupsParams,
    handler: async ({ groupIds }, context) => {
      assertSquadOwner(context)
      return { groups: await readCleanupGroups(runtimeBotGroups(context.runtime), groupIds) }
    }
  }),
  defineMethod({
    name: 'squad.cleanup.project',
    ...OWNER_ONLY,
    params: SquadCleanupProjectParams,
    handler: async ({ repoId }, context) => {
      assertSquadOwner(context)
      const repo = projectOf(context, repoId)
      const { worktrees } = await context.runtime.listDetectedManagedWorktrees(`id:${repo.id}`)
      const rowAt = (path: string) =>
        worktrees.find((worktree) => areRuntimePathsEqual(worktree.path, path))
      const groups = runtimeBotGroups(context.runtime).store.list()
      return {
        project: await readProjectLeftovers(
          repo.id,
          repo.path,
          {
            isManaged: (path) => rowAt(path)?.ownership === 'orca-managed',
            isListed: (path) => rowAt(path)?.visible === true
          },
          new Set(groups.map(({ id }) => id))
        )
      }
    }
  }),
  defineMethod({
    name: 'squad.cleanup.mergeGroup',
    ...OWNER_ONLY,
    params: SquadCleanupMergeGroupParams,
    handler: async (
      { groupId, head, thenArchive },
      context
    ): Promise<{ outcome: CleanupMergeOutcome }> => {
      assertSquadOwner(context)
      const groups = runtimeBotGroups(context.runtime)
      if (thenArchive && (await hasActiveBotGroupMembers(groups, groups.store.get(groupId)))) {
        throw new BotFailureError('groupBusyCannotArchive')
      }
      const { outcome, answered } = await mergeGroupForOwner(groups, groupId, head)
      if (answered) {
        const { botItems } = context.runtime
        const item = await botItems.store().get(answered.itemUid)
        if (item) {
          await botItems.store().ownerStatus({ uids: [item.uid], to: 'done' }, { kind: 'owner' })
          botItems.changed([item])
          await botItems.sendOwedMail()
        }
      }
      if (thenArchive && outcome.kind === 'merged') {
        await groups.archive(groupId)
      }
      return { outcome }
    }
  }),
  defineMethod({
    name: 'squad.cleanup.mergeCopy',
    ...OWNER_ONLY,
    params: SquadCleanupMergeCopyParams,
    handler: async ({ repoId, path, head }, context): Promise<{ outcome: CleanupMergeOutcome }> => {
      assertSquadOwner(context)
      const handle = await looseCopy(context, projectOf(context, repoId), path)
      const now = await git(handle.repoPath, ['rev-parse', `refs/heads/${handle.tempBranch}`])
      if (now !== head) {
        return { outcome: { kind: 'refused', reason: 'changed', message: '' } }
      }
      const result = await sharedTempWorktreeManager.mergeBack(handle)
      return {
        outcome: result.merged
          ? { kind: 'merged' }
          : { kind: 'refused', reason: result.reason, message: result.message }
      }
    }
  }),
  defineMethod({
    name: 'squad.cleanup.removeCopy',
    ...OWNER_ONLY,
    params: SquadCleanupCopyParams,
    handler: async ({ repoId, path, seen }, context) => {
      assertSquadOwner(context)
      const handle = await looseCopy(context, projectOf(context, repoId), path)
      const removal = await projectLeftoverRemoval.copy(handle, seen)
      context.runtime.notifyWorktreesChanged(repoId)
      return { removal }
    }
  }),
  defineMethod({
    name: 'squad.cleanup.removeWorktree',
    ...OWNER_ONLY,
    params: SquadCleanupWorktreeParams,
    handler: async ({ repoId, ...worktree }, context) => {
      assertSquadOwner(context)
      const removal = await projectLeftoverRemoval.worktree(
        projectOf(context, repoId).path,
        worktree
      )
      context.runtime.notifyWorktreesChanged(repoId)
      return { removal }
    }
  }),
  defineMethod({
    name: 'squad.cleanup.removeBranch',
    ...OWNER_ONLY,
    params: SquadCleanupBranchParams,
    handler: async ({ repoId, ...branch }, context) => {
      assertSquadOwner(context)
      return {
        removal: await projectLeftoverRemoval.branch(projectOf(context, repoId).path, branch)
      }
    }
  })
]
