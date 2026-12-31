import type {
  AgentSessionMutationEnvelope,
  AgentSessionMutationResult
} from '../../../../shared/agent-session/agent-session-wire'
import type {
  AgentSessionThreadGoalChange,
  AgentSessionThreadGoalResult
} from '../../../../shared/agent-session/thread-goals/agent-session-thread-goal-wire'
import { refuseThreadGoalUnsupported, threadGoalPlan } from './structured-agent-session-thread-goal'
import { assertChatNotPaused } from '../termination/structured-agent-session-pause-admission'
import {
  runStructuredAgentSessionMutation,
  type StructuredAgentSessionMutationContext
} from './structured-agent-session-mutation-context'
import { runWithReadyStructuredAgentSessionOperation } from './structured-agent-session-ready-operation'
import { openWithReadyStructuredAgentSessionChild } from './structured-agent-session-operation-child'
import type { StructuredAgentSessionCaller } from '../host/structured-agent-session-host-types'

export async function changeStructuredAgentSessionThreadGoal(
  context: StructuredAgentSessionMutationContext,
  caller: StructuredAgentSessionCaller,
  params: { envelope: AgentSessionMutationEnvelope; change: AgentSessionThreadGoalChange }
): Promise<AgentSessionMutationResult<AgentSessionThreadGoalResult>> {
  const plan = threadGoalPlan(params)
  return runWithReadyStructuredAgentSessionOperation(
    context,
    caller.callerKey,
    params.envelope,
    plan,
    (selection) =>
      runStructuredAgentSessionMutation(
        context,
        caller,
        params.envelope,
        {
          ...plan,
          run: (ctx) => {
            if (
              params.change.kind === 'set' ||
              (params.change.kind === 'status' && params.change.status === 'active')
            ) {
              assertChatNotPaused(context, params.envelope.sessionId)
            }
            return threadGoalPlan({ ...params, signal: selection.signal }).run(ctx)
          }
        },
        openWithReadyStructuredAgentSessionChild(context, params.envelope, selection)
      ),
    {
      goal: true,
      beforeAgent: (record) => {
        if (
          params.change.kind === 'set' ||
          (params.change.kind === 'status' && params.change.status === 'active')
        ) {
          assertChatNotPaused(context, params.envelope.sessionId)
        }
        return refuseThreadGoalUnsupported(
          context.deps.adapter,
          context.deps.agents,
          record?.provider
        )
      }
    }
  )
}
