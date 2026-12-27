// The Squad manager page's calls to the host it runs on.
import type { BotAgent } from '../../../../shared/bot-types'
import type { BotLaunch } from '../../../../shared/bots/bot-launch'
import type {
  SquadBotOperation,
  SquadBotOperationResult
} from '../../../../shared/bots/squad-bot-action'
import type {
  SquadManagerHistory,
  SquadManagerStatus,
  SquadManagerStreamFrame,
  SquadProposalApplyResult
} from '../../../../shared/bots/squad-manager'
import type { SquadProposal } from '../../../../shared/bots/squad-proposal'
import { callBotRpc, ownBotHost } from '@/lib/bot-hosts'
import { subscribeRuntimeRpc } from '@/runtime/rpc/subscriptions/runtime-rpc-subscribe'

/** Each operation's outcome, in the order sent. */
export async function applySquadBotOperations(
  operations: readonly SquadBotOperation[],
  soulBases: Readonly<Record<string, string>>
): Promise<SquadBotOperationResult[]> {
  const { results } = await callBotRpc<{ results: SquadBotOperationResult[] }>(
    ownBotHost(),
    'squad.bots.apply',
    { operations, soulBases }
  )
  return results
}

/** The names of the bots it made. */
export async function addCommonSquadBots(): Promise<string[]> {
  return (await callBotRpc<{ created: string[] }>(ownBotHost(), 'squad.bots.addCommon', {})).created
}

export async function applySquadProposal(
  proposal: SquadProposal
): Promise<SquadProposalApplyResult> {
  return callBotRpc<SquadProposalApplyResult>(ownBotHost(), 'squad.proposal.apply', {
    proposal
  })
}

export async function fetchSquadManagerStatus(): Promise<SquadManagerStatus> {
  return callBotRpc<SquadManagerStatus>(ownBotHost(), 'squad.manager.status', {})
}

export async function fetchSquadManagerHistory(): Promise<SquadManagerHistory> {
  return callBotRpc<SquadManagerHistory>(ownBotHost(), 'squad.manager.history', {})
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
  await callBotRpc(ownBotHost(), 'squad.manager.stop', {})
}

/** Sends a message and watches its answer; without one, watches the answer already under way. */
export async function subscribeSquadManagerTurn(
  message: {
    text: string
    images?: string[]
    agent?: BotAgent
    launch?: BotLaunch | null
  } | null,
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
