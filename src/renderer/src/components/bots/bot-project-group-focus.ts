import { useSyncExternalStore } from 'react'
import { openBotHomeTabById } from '@/lib/bot-home-open'
import type { ExecutionHostId } from '../../../../shared/execution-host/execution-host'

type BotProjectGroupFocus = { hostId: string; botId: string; groupId: string; nonce: number }

let current: BotProjectGroupFocus | null = null
const listeners = new Set<() => void>()
let sequence = 0

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Asks an employee's page to expand its execution detail for a project group. */
export function focusBotProjectGroup(hostId: string, botId: string, groupId: string): void {
  sequence += 1
  current = { hostId, botId, groupId, nonce: sequence }
  for (const listener of listeners) {
    listener()
  }
}

/** Opens an employee's page and expands that employee's execution detail for the group. */
export function openBotExecutionDetails(
  hostId: ExecutionHostId,
  botId: string,
  groupId?: string
): void {
  if (groupId) {
    focusBotProjectGroup(hostId, botId, groupId)
  }
  void openBotHomeTabById({ hostId, id: botId })
}

/** The group to expand for this bot, or null when the request targets another bot. */
export function useBotProjectGroupFocus(hostId: string, botId: string): string | null {
  return useSyncExternalStore(
    subscribe,
    () =>
      current && current.hostId === hostId && current.botId === botId ? current.groupId : null,
    () => null
  )
}
