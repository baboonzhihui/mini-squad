import { structuredAgentSessionPayloadFingerprint } from '../../shared/agent-session/lifecycle/operations/structured-agent-session-mutation'
import type { StructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-host'
import { mintAgentSessionOperationId } from '../runtime/orchestration/mailbox/structured-pointer/structured-pointer-operation-id'

/** Stops whatever turn the session is running, as Stop in its chat does. */
export function cancelBotSessionTurn(
  host: StructuredAgentSessionHost,
  callerKey: string,
  sessionId: string,
  options?: { onlyRunning?: true }
) {
  return host.cancel(
    { callerKey },
    {
      envelope: {
        sessionId,
        clientOperationId: mintAgentSessionOperationId(Date.now()),
        expectedRuntimeFence: host.deps.store.requireWritableRecord(sessionId).lease.runtimeFence,
        payloadFingerprint: structuredAgentSessionPayloadFingerprint({
          method: 'agentSession.cancel',
          sessionId,
          fields: {}
        })
      }
    },
    options
  )
}
