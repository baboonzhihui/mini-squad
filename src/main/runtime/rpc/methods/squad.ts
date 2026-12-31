import {
  getRepoExecutionHostId,
  getRepoRoutingConnectionId,
  LOCAL_EXECUTION_HOST_ID
} from '../../../../shared/execution-host/execution-host'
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
import { readSquadManagerStatus } from '../../../squad/squad-manager-status'
import { stopSquadManagerTurns } from '../../../squad/squad-manager-live-turn'
import { followSquadManagerTurn } from '../../../squad/squad-manager-follow'
import {
  readSquadManagerHistory,
  sendSquadManagerMessage
} from '../../../squad/squad-manager-runtime'
import { defineMethod, defineStreamingMethod, InvalidArgumentError, type RpcContext } from '../core'
import { groupHandoffBreaker } from '../../../bots/bot-group-handoff-breaker'
import { openHandoffHold } from '../../../bots/bot-group-handoff-hold'
import { resumeGroupHandoffs } from '../../../bots/bot-group-handoff-settle'
import { runtimeBotGroups } from '../../../bots/bot-group-runtime'
import { SQUAD_ROOM_METHODS } from './squad-room'
import { sharedRepoWriteLockQueue } from '../../../squad/write-lock-queue'
import { sharedTempWorktreeManager } from '../../../squad/temp-worktree-manager'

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
  ...SQUAD_ROOM_METHODS,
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
    handler: async (params) => ({ handle: await sharedTempWorktreeManager.create(params) })
  }),
  defineMethod({
    name: 'squad.tempWorktree.list',
    permission: 'workspace',
    share: 'not-shared',
    params: SquadTempWorktreeListParams,
    handler: async (params, context) => {
      if (params?.repoPath) {
        return { handles: await sharedTempWorktreeManager.list(params.repoPath) }
      }
      const local = context.runtime
        .listRepos()
        .filter(
          (repo) =>
            getRepoExecutionHostId(repo) === LOCAL_EXECUTION_HOST_ID &&
            !getRepoRoutingConnectionId(repo)
        )
      const found = await Promise.all(
        // A project whose folder is gone, or that is no Git repository, has none.
        local.map((repo) => sharedTempWorktreeManager.list(repo.path).catch(() => []))
      )
      const handles = new Map(found.flat().map((handle) => [handle.worktreePath, handle]))
      return { handles: [...handles.values()] }
    }
  }),
  defineMethod({
    name: 'squad.tempWorktree.mergeAndCleanup',
    permission: 'workspace',
    share: 'not-shared',
    params: SquadTempWorktreeHandleParams,
    handler: async (params) => {
      const handle = await sharedTempWorktreeManager.find(params.worktreePath)
      return { result: await sharedTempWorktreeManager.mergeBackAndCleanup(handle) }
    }
  }),
  defineMethod({
    name: 'squad.tempWorktree.cleanup',
    permission: 'workspace',
    share: 'not-shared',
    params: SquadTempWorktreeHandleParams,
    handler: async (params) => {
      await sharedTempWorktreeManager.cleanup(
        await sharedTempWorktreeManager.find(params.worktreePath)
      )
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
      return applySquadProposal(context.runtime, params.proposal, {
        changeBots: (operations) => applySquadBotOperations(context, operations, {})
      })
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
