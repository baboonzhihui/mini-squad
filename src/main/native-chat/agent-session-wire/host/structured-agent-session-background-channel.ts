import type * as HostTypes from './structured-agent-session-host-types'
import { StructuredAgentSessionBackgroundTaskChannel as Background } from '../publication/subscribers/structured-agent-session-background-task-channel'
import type { StructuredAgentSessionClientDelivery } from '../publication/subscribers/structured-agent-session-client-delivery'
import type { createStructuredAgentSessionPublicationWiring } from './structured-agent-session-publication-wiring'

export function createBackgroundChannel(
  deps: HostTypes.StructuredAgentSessionHostDeps,
  sessions: ReturnType<typeof createStructuredAgentSessionPublicationWiring>,
  clientDelivery: StructuredAgentSessionClientDelivery,
  conversation: ConstructorParameters<typeof Background>[3]
) {
  return new Background(
    deps,
    sessions,
    clientDelivery.subscribers,
    conversation,
    clientDelivery.readCurrentWork,
    clientDelivery
  )
}
