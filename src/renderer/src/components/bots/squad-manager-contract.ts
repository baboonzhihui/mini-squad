// Thin adapter between the squad manager UI and the shared backend contract.
import type { BotAgent } from '../../../../shared/bot-types'
import type { BotLaunch } from '../../../../shared/bots/bot-launch'
import { callBotRpc, ownBotHost } from '@/lib/bot-hosts'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'
import { subscribeRuntimeRpc } from '@/runtime/rpc/subscriptions/runtime-rpc-subscribe'
import type {
  SquadManagerHistory,
  SquadManagerStatus,
  SquadManagerStreamFrame,
  SquadProposalApplyResult
} from '../../../../shared/bots/squad-manager'
import type { SquadProposal } from '../../../../shared/bots/squad-proposal'
import type {
  SquadRoleProfile,
  SquadRoleProfileInput
} from '../../../../shared/bots/squad-role-profile'

export type { BotLaunch } from '../../../../shared/bots/bot-launch'
export type {
  SquadManagerHistory,
  SquadManagerHistoryMessage,
  SquadManagerStatus,
  SquadManagerStreamFrame,
  SquadManagerUnavailableReason,
  SquadProposalApplyResult
} from '../../../../shared/bots/squad-manager'
export type {
  SquadProposal,
  SquadProposalMember,
  SquadProposalParseResult,
  SquadProposalStaffing
} from '../../../../shared/bots/squad-proposal'
export {
  extractSquadProposalBlocks,
  formatSquadProposalBlock,
  parseSquadProposal,
  parseSquadProposalJson,
  SquadProposalSchema,
  SQUAD_PROPOSAL_FENCE,
  SQUAD_PROPOSAL_FIELD_LIMITS,
  SQUAD_PROPOSAL_MAX_MEMBERS,
  SQUAD_PROPOSAL_MIN_MEMBERS,
  SQUAD_PROPOSAL_VERSION,
  stripSquadProposalBlocks
} from '../../../../shared/bots/squad-proposal'
export type {
  SquadRoleAction,
  SquadRoleActionOperation,
  SquadRoleActionParseResult
} from '../../../../shared/bots/squad-role-action'
export {
  formatSquadRoleActionBlock,
  parseSquadRoleAction,
  parseSquadRoleActionJson,
  SquadRoleActionSchema,
  SQUAD_ROLE_ACTION_FENCE,
  SQUAD_ROLE_ACTION_MAX_OPS,
  SQUAD_ROLE_ACTION_VERSION,
  stripSquadRoleActionBlocks
} from '../../../../shared/bots/squad-role-action'
export type { SquadManagerReplyParsed } from '../../../../shared/bots/squad-manager-reply'
export {
  parseSquadManagerReply,
  stripSquadManagerBlocks
} from '../../../../shared/bots/squad-manager-reply'
export type {
  SquadRoleProfile,
  SquadRoleProfileInput
} from '../../../../shared/bots/squad-role-profile'
export {
  builtinSquadRoleProfile,
  isBuiltinSquadRoleId,
  isBuiltinSquadRoleModified,
  sameSquadRoleDefinition,
  SQUAD_BUILTIN_ROLE_PROFILES,
  SQUAD_ROLE_ID_PATTERN,
  SQUAD_ROLE_ID_RULE,
  SQUAD_ROLE_LIMITS,
  SQUAD_SKILL_NAME_PATTERN,
  SQUAD_SKILL_NAME_RULE,
  SquadRoleHandleSchema,
  SquadRoleIdSchema,
  SquadRoleProfileSchema,
  squadRoleProfilesFromBuiltins
} from '../../../../shared/bots/squad-role-profile'

export const localSquadManagerHost = { hostId: LOCAL_EXECUTION_HOST_ID } as const

export async function listSquadRoles(): Promise<SquadRoleProfile[]> {
  const result = await callBotRpc<{ roles: SquadRoleProfile[] }>(
    localSquadManagerHost,
    'squad.roles.list',
    {}
  )
  return result.roles
}

export async function saveSquadRole(role: SquadRoleProfileInput): Promise<SquadRoleProfile> {
  const result = await callBotRpc<{ role: SquadRoleProfile }>(
    localSquadManagerHost,
    'squad.roles.save',
    { role }
  )
  return result.role
}

export async function deleteSquadRole(id: string): Promise<void> {
  await callBotRpc(localSquadManagerHost, 'squad.roles.delete', { id })
}

export async function applySquadProposal(
  proposal: SquadProposal
): Promise<SquadProposalApplyResult> {
  return callBotRpc<SquadProposalApplyResult>(localSquadManagerHost, 'squad.proposal.apply', {
    proposal
  })
}

export async function fetchSquadManagerStatus(): Promise<SquadManagerStatus> {
  return callBotRpc<SquadManagerStatus>(localSquadManagerHost, 'squad.manager.status', {})
}

export async function fetchSquadManagerHistory(): Promise<SquadManagerHistory> {
  return callBotRpc<SquadManagerHistory>(localSquadManagerHost, 'squad.manager.history', {})
}

export async function resetSquadManagerSession(
  agent?: BotAgent,
  launch?: BotLaunch | null
): Promise<{
  sessionId: string
  agent: BotAgent | null
  launch?: BotLaunch
  status: SquadManagerStatus
}> {
  return callBotRpc(localSquadManagerHost, 'squad.manager.reset', {
    ...(agent ? { agent } : {}),
    ...(launch !== undefined ? { launch } : {})
  })
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

const STREAM_ERROR_CODES = new Set([
  'bots_disabled',
  'no_engine',
  'send_failed',
  'turn_failed',
  'timeout',
  'cancelled',
  'unknown'
])

/** Validates one streaming frame from `squad.manager.send`; malformed frames are ignored. */
export function readSquadManagerStreamFrame(value: unknown): SquadManagerStreamFrame | null {
  if (!isRecord(value) || typeof value.type !== 'string') {
    return null
  }
  if (
    value.type === 'start' &&
    typeof value.sessionId === 'string' &&
    typeof value.agent === 'string'
  ) {
    return value as unknown as SquadManagerStreamFrame
  }
  if (value.type === 'progress' && typeof value.text === 'string') {
    return value as unknown as SquadManagerStreamFrame
  }
  if (
    value.type === 'done' &&
    typeof value.sessionId === 'string' &&
    typeof value.agent === 'string' &&
    isRecord(value.message) &&
    typeof value.message.id === 'string' &&
    (value.message.role === 'user' || value.message.role === 'assistant') &&
    typeof value.message.text === 'string'
  ) {
    return value as unknown as SquadManagerStreamFrame
  }
  if (
    value.type === 'error' &&
    typeof value.code === 'string' &&
    STREAM_ERROR_CODES.has(value.code) &&
    typeof value.message === 'string'
  ) {
    return value as unknown as SquadManagerStreamFrame
  }
  return null
}

export async function stopSquadManagerTurn(): Promise<void> {
  await callBotRpc(localSquadManagerHost, 'squad.manager.stop', {})
}

/** Sends a message and watches its answer; without one, watches the answer already under way. */
export async function subscribeSquadManagerTurn(
  message: { text: string; agent?: BotAgent; launch?: BotLaunch | null } | null,
  handlers: {
    onFrame: (frame: SquadManagerStreamFrame) => void
    onError: (error: unknown) => void
    onClose: () => void
  }
): Promise<{ unsubscribe: () => void }> {
  return subscribeRuntimeRpc(
    ownBotHost().target,
    message ? 'squad.manager.send' : 'squad.manager.follow',
    message ?? {},
    {
      onEvent: (result) => {
        const frame = readSquadManagerStreamFrame(result)
        if (frame) {
          handlers.onFrame(frame)
        }
      },
      onError: handlers.onError,
      onClose: handlers.onClose
    }
  )
}
