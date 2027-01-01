// RPC-side close guard enforcement for bot item writes (`done`, `cancel`, `set --status done|canceled`).
import {
  assertBotItemCloseAllowed,
  inspectBotItemCloseGuard
} from '../../../bots/bot-item-close-guard'
import {
  assertBotItemCloseForceArgs,
  linkWords,
  type BotItemGroupAuthority
} from '../../../bots/bot-items-input'
import type { BotItemRecord } from '../../../bots/bot-items-schema'
import { assertBotItemOwnerWrite } from '../../../bots/bot-items-tables'
import type { RpcContext } from '../core'
import type { BotItemWriter } from './bots-items-caller'

export async function checkBotItemCloseGuard(args: {
  context: RpcContext
  writer: BotItemWriter
  item: BotItemRecord
  to: 'done' | 'canceled'
  note?: string
  reason?: string
  force?: boolean
  groupAuthority?: BotItemGroupAuthority
}): Promise<{ checkedLinks?: string[] }> {
  const { context, writer, item, to, note, reason, force, groupAuthority } = args
  context.signal?.throwIfAborted()
  assertBotItemOwnerWrite(item, writer.actor, to, groupAuthority)
  assertBotItemCloseForceArgs({ to, note, reason, force })
  if (force) {
    return {}
  }
  const { botItems } = context.runtime
  const rawLinks = await botItems.store().links(item.uid)
  if (rawLinks.length === 0) {
    return { checkedLinks: [] }
  }
  context.signal?.throwIfAborted()
  const links = await botItems.join.readCloseGuardLinkViews(rawLinks)
  context.signal?.throwIfAborted()
  const { openWork } = await inspectBotItemCloseGuard(
    links,
    botItems.refreshPrState,
    Date.now,
    context.signal
  )
  context.signal?.throwIfAborted()
  assertBotItemCloseAllowed(item, to, openWork)
  return { checkedLinks: rawLinks.map(linkWords) }
}
