import { refuse } from '../../../../shared/agent-session/failures/agent-session-wire-refusals'
import type { StructuredAgentSessionAttachContext } from './structured-agent-session-attach-context'
import type { AgentSessionAttachParams } from './structured-agent-session-attach'
import {
  adapterSupportsCreateIfDeclared,
  hostCanStartRecord
} from '../providers/structured-agent-session-provider-support'

export function foundingRefusal(
  deps: StructuredAgentSessionAttachContext['deps'],
  params: AgentSessionAttachParams,
  prior: ReturnType<StructuredAgentSessionAttachContext['deps']['store']['getRecord']>
) {
  if (params.envelope.expectedRuntimeFence !== null || params.agent !== params.provider) {
    return refuse(
      'agent_session_operation_invalid',
      { reason: 'requestMalformed' },
      'The create request is malformed.'
    )
  }
  if (
    prior
      ? !hostCanStartRecord(deps, prior)
      : !deps.agents.definition(params.agent) ||
        !adapterSupportsCreateIfDeclared(deps.adapter, params.location, params.agent)
  ) {
    return refuse(
      'structured_agent_session_unsupported',
      { reason: 'hostUnsupported' },
      'This execution host cannot create the requested chat.'
    )
  }
  return null
}
