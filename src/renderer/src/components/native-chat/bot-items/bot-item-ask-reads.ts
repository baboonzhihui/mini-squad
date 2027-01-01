// What the chat's question rows read of their items: one read per item however many rows ask, kept
// after they scroll away, re-read when the host says the item changed or comes back. No timer.
import { useCallback, useSyncExternalStore } from 'react'
import { showBotItem } from '@/components/bots/items/use-bot-items'
import { onBotsChanged } from '@/lib/bots-changed-window-event'
import {
  botItemAskNeedsEarlier,
  type BotItemAskRead
} from '../../../../../shared/bots/bot-item-ask-state'
import { botItemsNoticeParts } from '../../../../../shared/bots/bot-items-notice-parts'
import type { BotChangeScope } from '../../../../../shared/bots/bot-change-scope'
import type { ExecutionHostId } from '../../../../../shared/execution-host/execution-host'

const KEPT_READS = 200

type Entry = {
  hostId: ExecutionHostId
  botId: string | undefined
  uid: string
  asks: Set<string>
  read: BotItemAskRead | null
  listeners: Set<() => void>
  reading: boolean
  again: boolean
  stop: (() => void) | null
}

const entries = new Map<string, Entry>()

async function readThrough(entry: Entry): Promise<BotItemAskRead> {
  const bot = { hostId: entry.hostId, id: entry.botId }
  const page = await showBotItem(bot, entry.uid, { newest: true })
  const { item } = page
  let { events, earlierCursor } = page
  const closed = item.status === 'done' || item.status === 'canceled'
  while (
    !closed &&
    earlierCursor &&
    [...entry.asks].some((ask) => botItemAskNeedsEarlier(events, ask))
  ) {
    const earlier = await showBotItem(bot, entry.uid, { newest: true, before: earlierCursor })
    events = [...earlier.events, ...events]
    earlierCursor = earlier.earlierCursor
  }
  return { item, events }
}

async function refresh(entry: Entry): Promise<void> {
  if (entry.reading) {
    entry.again = true
    return
  }
  entry.reading = true
  do {
    entry.again = false
    try {
      entry.read = await readThrough(entry)
      entry.listeners.forEach((listener) => listener())
    } catch (error: unknown) {
      // The last good read stands; the next change or reconnect reads again.
      console.warn('[bots] items: reading a question’s item failed', error)
    }
  } while (entry.again)
  entry.reading = false
}

function concerns(scope: BotChangeScope | undefined, { botId, uid }: Entry): boolean {
  if (botId) {
    return botItemsNoticeParts(scope, botId)?.includes(uid) ?? true
  }
  // No owner known: only a notice naming every changed bot's items can rule this one out.
  const named = scope?.itemUids
  if (!named || !scope.botIds?.every((id) => named[id])) {
    return true
  }
  return Object.values(named).some((uids) => uids.includes(uid))
}

function trim(): void {
  for (const [key, entry] of entries) {
    if (entries.size <= KEPT_READS) {
      return
    }
    if (entry.listeners.size === 0) {
      entries.delete(key)
    }
  }
}

function entryFor(hostId: ExecutionHostId, botId: string | undefined, uid: string): Entry {
  const key = `${hostId}|${botId ?? ''}|${uid}`
  let entry = entries.get(key)
  if (!entry) {
    entry = {
      hostId,
      botId,
      uid,
      asks: new Set(),
      read: null,
      listeners: new Set(),
      reading: false,
      again: false,
      stop: null
    }
    entries.set(key, entry)
    trim()
  }
  return entry
}

function subscribe(entry: Entry, askId: string | undefined, listener: () => void): () => void {
  const first = entry.listeners.size === 0
  const newAsk = askId !== undefined && !entry.asks.has(askId)
  if (askId) {
    entry.asks.add(askId)
  }
  entry.listeners.add(listener)
  if (first) {
    entry.stop = onBotsChanged(
      (_host, scope) => {
        if (concerns(scope, entry)) {
          void refresh(entry)
        }
      },
      entry.hostId,
      { ...(entry.botId ? { botId: entry.botId } : {}), kinds: ['items'] }
    )
  }
  if (first || newAsk) {
    void refresh(entry)
  }
  return () => {
    entry.listeners.delete(listener)
    if (entry.listeners.size === 0) {
      entry.stop?.()
      entry.stop = null
    }
  }
}

/** The item as last read for a question row; null until a read lands, or with no host to ask. */
export function useBotItemAskRead(
  hostId: ExecutionHostId | null,
  botId: string | undefined,
  uid: string,
  askId: string | undefined
): BotItemAskRead | null {
  const watch = useCallback(
    (listener: () => void) =>
      hostId ? subscribe(entryFor(hostId, botId, uid), askId, listener) : () => {},
    [hostId, botId, uid, askId]
  )
  return useSyncExternalStore(watch, () => (hostId ? entryFor(hostId, botId, uid).read : null))
}
