import { resolve } from 'node:path'
import { parseSquadHandoffFromText } from '../../../../shared/squad/handoff-protocol'
import {
  SquadHandoffResetCircuitBreakerParams,
  SquadHandoffStatusParams,
  SquadHandoffValidateParams,
  SquadManagerFollowParams,
  SquadManagerHistoryParams,
  SquadManagerResetParams,
  SquadManagerSendParams,
  SquadManagerStatusParams,
  SquadManagerStopParams,
  SquadProposalApplyParams,
  SquadRolesDeleteParams,
  SquadRolesListParams,
  SquadRolesSaveParams,
  SquadTempWorktreeCreateParams,
  SquadTempWorktreeHandleParams,
  SquadTempWorktreeListParams,
  SquadWriteLockStatusParams
} from '../../../../shared/rpc-contract/squad-params'
import { defaultSquadRoleLibrary } from '../../../squad/squad-role-library'
import { applySquadProposal } from '../../../squad/squad-proposal-apply'
import { stopSquadManagerTurns } from '../../../squad/squad-manager-live-turn'
import { followSquadManagerTurn } from '../../../squad/squad-manager-follow'
import {
  readSquadManagerHistory,
  readSquadManagerStatus,
  resetSquadManagerConversation,
  sendSquadManagerMessage
} from '../../../squad/squad-manager-runtime'
import { defineMethod, defineStreamingMethod, InvalidArgumentError, type RpcContext } from '../core'
import { groupHandoffBreaker } from '../../../bots/bot-group-handoff-breaker'
import { resumeGroupHandoffs } from '../../../bots/bot-group-mention-handoffs'
import { runtimeBotGroups } from '../../../bots/bot-group-runtime'
import { sharedRepoWriteLockQueue } from '../../../squad/write-lock-queue'
import {
  sharedTempWorktreeManager,
  type TempWorktreeHandle
} from '../../../squad/temp-worktree-manager'
const activeTempWorktrees = new Map<string, TempWorktreeHandle>()

/** Only the owner's desktop or a human paired device; agents, CLI and mobile/teammate views are refused. */
function assertSquadOwner(context: Pick<RpcContext, 'caller' | 'callerScope'>): void {
  const caller = context.caller
  const humanOwner =
    caller?.kind === 'desktop' || (caller?.kind === 'paired-device' && caller.agent !== true)
  const scope = context.callerScope?.kind
  if (!humanOwner || scope === 'bot-share' || scope === 'mobile') {
    throw new InvalidArgumentError('Only the owner can use squad manager and role library RPCs.')
  }
}

export const SQUAD_METHODS = [
  defineMethod({
    name: 'squad.writeLock.status',
    permission: 'workspace',
    share: 'not-shared',
    params: SquadWriteLockStatusParams,
    handler: (params) => ({
      snapshot: sharedRepoWriteLockQueue.snapshot(params.repoPath)
    })
  }),
  defineMethod({
    name: 'squad.tempWorktree.create',
    permission: 'workspace',
    share: 'not-shared',
    params: SquadTempWorktreeCreateParams,
    handler: async (params) => {
      const handle = await sharedTempWorktreeManager.create(params)
      activeTempWorktrees.set(handle.worktreePath, handle)
      return { handle }
    }
  }),
  defineMethod({
    name: 'squad.tempWorktree.list',
    permission: 'workspace',
    share: 'not-shared',
    params: SquadTempWorktreeListParams,
    handler: (params) => {
      const filterRepo = params?.repoPath ? resolve(params.repoPath) : null
      const handles = [...activeTempWorktrees.values()].filter(
        (entry) => filterRepo === null || entry.repoPath === filterRepo
      )
      return { handles }
    }
  }),
  defineMethod({
    name: 'squad.tempWorktree.mergeAndCleanup',
    permission: 'workspace',
    share: 'not-shared',
    params: SquadTempWorktreeHandleParams,
    handler: async (params) => {
      const key = resolve(params.worktreePath)
      const handle = activeTempWorktrees.get(key)
      if (!handle) {
        throw new Error(`未找到活动临时 worktree：${key}`)
      }
      const result = await sharedTempWorktreeManager.mergeBackAndCleanup(handle)
      if (result.merged) {
        activeTempWorktrees.delete(key)
      }
      return { result }
    }
  }),
  defineMethod({
    name: 'squad.tempWorktree.cleanup',
    permission: 'workspace',
    share: 'not-shared',
    params: SquadTempWorktreeHandleParams,
    handler: async (params) => {
      const key = resolve(params.worktreePath)
      const handle = activeTempWorktrees.get(key)
      if (!handle) {
        throw new Error(`未找到活动临时 worktree：${key}`)
      }
      await sharedTempWorktreeManager.cleanup(handle)
      activeTempWorktrees.delete(key)
      return { cleaned: true }
    }
  }),
  defineMethod({
    name: 'squad.handoff.validate',
    permission: 'workspace',
    share: 'not-shared',
    params: SquadHandoffValidateParams,
    handler: (params) => parseSquadHandoffFromText(params.text)
  }),
  defineMethod({
    name: 'squad.handoff.resetCircuitBreaker',
    permission: 'workspace',
    share: 'not-shared',
    params: SquadHandoffResetCircuitBreakerParams,
    handler: async (params, context) => ({
      ok: true,
      woken: await resumeGroupHandoffs(
        runtimeBotGroups(context.runtime),
        params.groupId,
        params.rootRequestId,
        params.pausedMessageId
      )
    })
  }),
  defineMethod({
    name: 'squad.handoff.status',
    permission: 'workspace',
    share: 'not-shared',
    params: SquadHandoffStatusParams,
    handler: (params) => groupHandoffBreaker.getGroupStatus(params.groupId)
  }),
  defineMethod({
    name: 'squad.roles.list',
    permission: 'workspace',
    share: 'not-shared',
    params: SquadRolesListParams,
    handler: async (_params, context) => {
      assertSquadOwner(context)
      return { roles: await defaultSquadRoleLibrary().list() }
    }
  }),
  defineMethod({
    name: 'squad.roles.save',
    permission: 'workspace',
    share: 'not-shared',
    params: SquadRolesSaveParams,
    handler: async (params, context) => {
      assertSquadOwner(context)
      const role = await defaultSquadRoleLibrary().save(params.role)
      return { role }
    }
  }),
  defineMethod({
    name: 'squad.roles.delete',
    permission: 'workspace',
    share: 'not-shared',
    params: SquadRolesDeleteParams,
    handler: async (params, context) => {
      assertSquadOwner(context)
      return defaultSquadRoleLibrary().delete(params.id)
    }
  }),
  defineMethod({
    name: 'squad.proposal.apply',
    permission: 'workspace',
    share: 'not-shared',
    params: SquadProposalApplyParams,
    handler: async (params, context) => {
      assertSquadOwner(context)
      return applySquadProposal(context.runtime, params.proposal)
    }
  }),
  defineMethod({
    name: 'squad.manager.status',
    permission: 'workspace',
    share: 'not-shared',
    params: SquadManagerStatusParams,
    handler: async (_params, context) => {
      assertSquadOwner(context)
      return readSquadManagerStatus(context.runtime)
    }
  }),
  defineMethod({
    name: 'squad.manager.history',
    permission: 'workspace',
    share: 'not-shared',
    params: SquadManagerHistoryParams,
    handler: async (_params, context) => {
      assertSquadOwner(context)
      return readSquadManagerHistory(context.runtime)
    }
  }),
  defineMethod({
    name: 'squad.manager.reset',
    permission: 'workspace',
    share: 'not-shared',
    params: SquadManagerResetParams,
    handler: async (params, context) => {
      assertSquadOwner(context)
      return resetSquadManagerConversation(context.runtime, params)
    }
  }),
  defineStreamingMethod({
    name: 'squad.manager.send',
    permission: 'workspace',
    share: 'not-shared',
    params: SquadManagerSendParams,
    handler: async (params, context, emitFrame) => {
      assertSquadOwner(context)
      await sendSquadManagerMessage(
        context.runtime,
        params,
        (frame) => emitFrame(frame),
        context.signal
      )
    }
  }),
  defineStreamingMethod({
    name: 'squad.manager.follow',
    permission: 'workspace',
    share: 'not-shared',
    params: SquadManagerFollowParams,
    handler: async (_params, context, emitFrame) => {
      assertSquadOwner(context)
      await followSquadManagerTurn(context.runtime, (frame) => emitFrame(frame), context.signal)
    }
  }),
  defineMethod({
    name: 'squad.manager.stop',
    permission: 'workspace',
    share: 'not-shared',
    params: SquadManagerStopParams,
    handler: async (_params, context) => {
      assertSquadOwner(context)
      return { stopped: stopSquadManagerTurns(context.runtime) }
    }
  })
]
