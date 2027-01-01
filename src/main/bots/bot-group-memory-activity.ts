import { botGroupSessionIds, type BotGroup } from '../../shared/bots/bot-group'
import { normalizeGroupMemoryReserveGb } from '../../shared/bots-global-settings'
import { getStructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { hasInFlightArbitration, isBotGroupArchived } from './bot-group-cleanup-state'
import type { BotGroupRuntime } from './bot-group-runtime'
import { collectHostMemory } from '../memory/host-memory'
import { BotGroupMemoryQueue } from './bot-group-memory-queue'

export function createBotGroupMemoryQueue(groups: BotGroupRuntime): BotGroupMemoryQueue {
  return new BotGroupMemoryQueue({
    active: () => activeGroupsForMemory(groups),
    availableMemory: async () => (await collectHostMemory()).availableMemory,
    reserveGb: () =>
      normalizeGroupMemoryReserveGb(
        groups.runtime.requireStore?.().getSettings().groupMemoryReserveGb
      ),
    changed: (groupId) => groups.changed(groupId)
  })
}

export async function activeGroupsForMemory(groups: BotGroupRuntime): Promise<Set<string>> {
  const active = new Set(
    groups.store
      .pending()
      .flatMap(({ message, turn }) =>
        groups.deliveries.has(turn.operationId) ? [message.groupId] : []
      )
  )
  const host = getStructuredAgentSessionHost()
  await Promise.all(
    groups.store.listing().map(async (group) => {
      if (active.has(group.id) || isBotGroupArchived(group)) {
        return
      }
      if (
        hasInFlightArbitration(groups, group) ||
        (host && (await hasWorkingMember(host, group)))
      ) {
        active.add(group.id)
      }
    })
  )
  return active
}

async function hasWorkingMember(
  host: NonNullable<ReturnType<typeof getStructuredAgentSessionHost>>,
  group: BotGroup
): Promise<boolean> {
  for (const sessionId of new Set(botGroupSessionIds([group, ...(group.threads ?? [])]))) {
    const work = await host.currentWork?.(sessionId).catch(() => null)
    if (work?.working() || work?.activeTurn() || work?.owesAnySend()) {
      return true
    }
  }
  return false
}
