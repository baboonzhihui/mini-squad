import { botGroupSessionIds, type BotGroup } from '../../shared/bots/bot-group'
import { normalizeGroupMemoryReserveGb } from '../../shared/bots-global-settings'
import { getStructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { hasInFlightArbitration, isBotGroupArchived } from './bot-group-cleanup-state'
import type { BotGroupRuntime } from './bot-group-runtime'
import { collectHostMemory } from '../memory/host-memory'
import { BotGroupMemoryQueue } from './bot-group-memory-queue'
import type { OrchestrationDb } from '../runtime/orchestration/db/orchestration-db'
import { isHostShuttingDown } from '../startup/quit/host-shutdown-state'

export function createBotGroupMemoryQueue(
  groups: BotGroupRuntime,
  db: OrchestrationDb
): BotGroupMemoryQueue {
  let current = true
  const store = settingsStore(groups)
  const queue = new BotGroupMemoryQueue({
    active: () => activeGroupsForMemory(groups),
    availableMemory: async () => (await collectHostMemory()).availableMemory,
    reserveGb: () => normalizeGroupMemoryReserveGb(store?.getSettings().groupMemoryReserveGb),
    changed: (groupId) => groups.runtime.notifyBotGroupsChanged([groupId]),
    current: () => current && !isHostShuttingDown(),
    pending: (operationId) => groups.store.pendingContext(operationId) !== null
  })
  const unwatch = store?.onSettingsChanged?.((updates) => {
    if ('groupMemoryReserveGb' in updates) {
      queue.recheck()
    }
  })
  db.onClose?.(() => {
    current = false
    queue.prune()
    unwatch?.()
  })
  return queue
}

/** A runtime without a settings store, as its room-only callers have, keeps the default reserve. */
function settingsStore(groups: BotGroupRuntime) {
  try {
    return groups.runtime.requireStore?.()
  } catch {
    return undefined
  }
}

export async function activeGroupsForMemory(groups: BotGroupRuntime): Promise<Set<string>> {
  const active = new Set(
    groups.store
      .pending()
      .flatMap(({ message, turn }) =>
        groups.deliveries.has(turn.operationId) ? [message.groupId] : []
      )
  )
  for (const groupId of groups.backgroundChecks.activeGroups(Date.now())) {
    active.add(groupId)
  }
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
    if (
      work &&
      !work.hasActionablePrompt() &&
      (work.working() || work.activeTurn() || work.owesAnySend())
    ) {
      return true
    }
  }
  return false
}
