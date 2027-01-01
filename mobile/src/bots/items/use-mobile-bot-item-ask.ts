// What a chat's question rows read of their items on the phone: one read per item, refreshed the way
// the host list is (the host's botsChanged, a reconnect, the foreground), only for rows on screen.
import { useCallback, useContext, useSyncExternalStore } from 'react'
import { AppState } from 'react-native'
import {
  botItemAskChangeConcerns,
  botItemAskPartAnswered,
  botItemAskState,
  readBotItemThroughAsks,
  type BotItemAskRead,
  type BotItemAskState
} from '../../../../src/shared/bots/bot-item-ask-state'
import type { BotItemStatus } from '../../../../src/shared/bots/bot-items'
import type { NativeChatBotAskedItem } from '../../../../src/shared/native-chat/transcript/bot-chat/native-chat-bot-chat-rows'
import { MobileNativeChatItemSourceContext } from '../../session/native-chat/transcript/projection/mobile-native-chat-item-read'
import { useMobileNativeChatRowVisible } from '../../session/native-chat/transcript/viewport/mobile-native-chat-row-visibility'
import type { RpcClient } from '../../transport/rpc/rpc-client-contract'
import { startHostBotRefresh } from '../host-bot-refresh'
import { readBotItem } from './bot-item-operations'

type Entry = {
  uid: string
  asks: Set<string>
  read: BotItemAskRead | null
  listeners: Set<() => void>
  reading: boolean
  again: boolean
}

type Reads = { entries: Map<string, Entry>; stop: (() => void) | null }

const readsByClient = new WeakMap<RpcClient, Reads>()

function entryFor(client: RpcClient, uid: string): { reads: Reads; entry: Entry } {
  let reads = readsByClient.get(client)
  if (!reads) {
    reads = { entries: new Map(), stop: null }
    readsByClient.set(client, reads)
  }
  let entry = reads.entries.get(uid)
  if (!entry) {
    entry = { uid, asks: new Set(), read: null, listeners: new Set(), reading: false, again: false }
    reads.entries.set(uid, entry)
  }
  return { reads, entry }
}

async function refresh(client: RpcClient, entry: Entry): Promise<void> {
  if (entry.reading) {
    entry.again = true
    return
  }
  entry.reading = true
  do {
    entry.again = false
    try {
      entry.read = await readBotItemThroughAsks(async (before) => {
        const page = await readBotItem(client, entry.uid, { newest: true, before })
        if (page.kind !== 'read') {
          throw new Error(page.kind)
        }
        return page.value
      }, entry.asks)
      entry.listeners.forEach((listener) => listener())
    } catch {
      // The last good read stands; the next change, reconnect or foreground reads again.
    }
  } while (entry.again)
  entry.reading = false
}

function subscribe(
  client: RpcClient,
  uid: string,
  askId: string | undefined,
  listener: () => void
): () => void {
  const { reads, entry } = entryFor(client, uid)
  const unread = entry.listeners.size === 0 || (askId !== undefined && !entry.asks.has(askId))
  if (askId) {
    entry.asks.add(askId)
  }
  entry.listeners.add(listener)
  if (!reads.stop) {
    // Starting reads every watched item once.
    reads.stop = startHostBotRefresh({
      client,
      appState: AppState,
      refresh: (scope) => {
        for (const watched of reads.entries.values()) {
          if (watched.listeners.size > 0 && botItemAskChangeConcerns(scope, watched.uid)) {
            void refresh(client, watched)
          }
        }
      },
      listed: () => true,
      interest: () => ({ kinds: ['items'] })
    })
  } else if (unread) {
    void refresh(client, entry)
  }
  return () => {
    entry.listeners.delete(listener)
    if ([...reads.entries.values()].every((watched) => watched.listeners.size === 0)) {
      reads.stop?.()
      reads.stop = null
    }
  }
}

/** Where a row's question stands; `waiting` (the row as it was) until a read says otherwise. */
export function useMobileBotItemAsk(
  asked: NativeChatBotAskedItem | undefined,
  rowId: string
): {
  state: BotItemAskState
  status: BotItemStatus | null
  part: { count: number; total: number } | null
} {
  const client = useContext(MobileNativeChatItemSourceContext)?.client ?? null
  const visible = useMobileNativeChatRowVisible(asked ? rowId : null)
  const uid = asked?.uid
  const askId = asked?.questionId
  const watch = useCallback(
    (listener: () => void) =>
      client && uid && visible ? subscribe(client, uid, askId, listener) : () => {},
    [client, uid, askId, visible]
  )
  const getRead = () => (client && uid ? entryFor(client, uid).entry.read : null)
  const read = useSyncExternalStore(watch, getRead, getRead)
  const state = botItemAskState(read, askId)
  return {
    state,
    status: state === 'waiting' ? null : (read?.item.status ?? null),
    part: state === 'answered' ? botItemAskPartAnswered(read, askId) : null
  }
}
