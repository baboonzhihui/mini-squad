import { resolve } from 'node:path'
import { parseSquadHandoffFromText } from '../../../../shared/squad/handoff-protocol'
import {
  SquadBotsAddCommonParams,
  SquadBotsApplyParams,
  SquadClaudeServiceParams,
  SquadGroupsStatusParams,
  SquadHandoffResetCircuitBreakerParams,
  SquadHandoffStatusParams,
  SquadHandoffValidateParams,
  SquadManagerFollowParams,
  SquadManagerHistoryParams,
  SquadManagerProfileParams,
  SquadManagerSendParams,
  SquadManagerStatusParams,
  SquadManagerStopParams,
  SquadManagerUpdateParams,
  SquadProposalApplyParams,
  SquadTempWorktreeCreateParams,
  SquadTempWorktreeHandleParams,
  SquadTempWorktreeListParams,
  SquadWriteLockStatusParams
} from '../../../../shared/rpc-contract/squad-params'
import { readClaudeThirdPartyService } from '../../../claude/configuration/claude-third-party-service'
import { applySquadBotOperations } from '../../../squad/squad-bots-apply'
import { readSquadGroupsStatus } from '../../../squad/squad-groups-status'
import { addCommonSquadBots } from '../../../squad/squad-roles-to-bots'
import { applySquadProposal } from '../../../squad/squad-proposal-apply'
import {
  readSquadManagerProfile,
  updateSquadManagerProfile
} from '../../../squad/squad-manager-session'
import { stopSquadManagerTurns } from '../../../squad/squad-manager-live-turn'
import { followSquadManagerTurn } from '../../../squad/squad-manager-follow'
import {
  readSquadManagerHistory,
  readSquadManagerStatus,
  sendSquadManagerMessage
} from '../../../squad/squad-manager-runtime'
import { defineMethod, defineStreamingMethod, InvalidArgumentError, type RpcContext } from '../core'
import { groupHandoffBreaker } from '../../../bots/bot-group-handoff-breaker'
import { openHandoffHold } from '../../../bots/bot-group-handoff-hold'
import { resumeGroupHandoffs } from '../../../bots/bot-group-handoff-settle'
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
    throw new InvalidArgumentError('Only the owner can use the squad manager.')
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
    handler: (params, context) => {
      const { store } = runtimeBotGroups(context.runtime)
      const group = store.list().find((entry) => entry.id === params.groupId)
      return {
        ...groupHandoffBreaker.getGroupStatus(params.groupId),
        hold: group ? (openHandoffHold({ store }, group)?.state ?? null) : null
      }
    }
  }),
  defineMethod({
    name: 'squad.groups.status',
    permission: 'workspace',
    share: 'not-shared',
    params: SquadGroupsStatusParams,
    handler: async (_params, context) => {
      assertSquadOwner(context)
      return { groups: await readSquadGroupsStatus(context.runtime) }
    }
  }),
  defineMethod({
    name: 'squad.claude.service',
    permission: 'workspace',
    share: 'not-shared',
    params: SquadClaudeServiceParams,
    handler: async (_params, context) => {
      assertSquadOwner(context)
      return { service: await readClaudeThirdPartyService() }
    }
  }),
  defineMethod({
    name: 'squad.bots.apply',
    permission: 'workspace',
    share: 'not-shared',
    params: SquadBotsApplyParams,
    handler: async (params, context) => {
      assertSquadOwner(context)
      return {
        results: await applySquadBotOperations(context, params.operations, params.soulBases)
      }
    }
  }),
  defineMethod({
    name: 'squad.bots.addCommon',
    permission: 'workspace',
    share: 'not-shared',
    params: SquadBotsAddCommonParams,
    handler: async (_params, context) => {
      assertSquadOwner(context)
      return { created: await addCommonSquadBots(context.runtime) }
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
    name: 'squad.manager.profile',
    permission: 'workspace',
    share: 'not-shared',
    params: SquadManagerProfileParams,
    handler: (_params, context) => {
      assertSquadOwner(context)
      return readSquadManagerProfile(context.runtime)
    }
  }),
  defineMethod({
    name: 'squad.manager.update',
    permission: 'workspace',
    share: 'not-shared',
    params: SquadManagerUpdateParams,
    handler: async (params, context) => {
      assertSquadOwner(context)
      return updateSquadManagerProfile(context.runtime, params)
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
        context.signal,
        { local: context.caller?.kind === 'desktop' }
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
