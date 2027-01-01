// `bots.items.link` RPC handler and link metadata helpers.
import type { Automation } from '../../../../shared/automations/automation-definition'
import { itemWaitFacts, type ItemWaitFacts } from '../../../../shared/automations/item-wait-events'
import type { Bot } from '../../../../shared/bot-types'
import { BotItemsLink } from '../../../../shared/rpc-contract/bots-items-params'
import {
  dispatchStarterBotId,
  linksOutsideLinkedChains
} from '../../../bots/bot-item-dispatch-facts'
import {
  assertBotItemLinkRoom,
  linkWords,
  type BotItemLinkInput
} from '../../../bots/bot-items-input'
import { assertBotItemAttach } from '../../../bots/bot-item-write-auth'
import type { OrchestrationDb } from '../../orchestration/db/orchestration-db'
import { defineMethod } from '../core'
import {
  parseWritableItemLink,
  resolveItem,
  writeResult,
  writerOf
} from './bots-items-write-support'

export const BOT_ITEMS_LINK_METHOD = defineMethod({
  name: 'bots.items.link',
  permission: 'workspace',
  share: 'not-shared',
  params: BotItemsLink,
  handler: async (params, context) => {
    const writer = writerOf(params, context)
    const store = context.runtime.botItems.store()
    const item = await resolveItem(store, params.item)
    const db = context.runtime.getOrchestrationDb()
    const requested = params.refs.map((ref) => parseWritableItemLink(ref, item.number))
    const startedBy: Record<string, string | null> =
      item.ownerBotId === writer.bot.id
        ? {}
        : startersOf(db, requested, context.runtime.bots.list())
    // Every worker named is checked, one already linked too, so a mixed call fails whole.
    assertBotItemAttach(item, writer.actor, requested, (id) => startedBy[id] ?? null)
    // A step of a follow-up chain the item already links is that worker again: no second link.
    const held = await store.links(item.uid)
    const links = linksOutsideLinkedChains(db, held, requested)
    if (params.check) {
      // The write's own bound, so nothing is created that can't link.
      const fresh = links.filter((l) => !held.some((h) => h.kind === l.kind && h.ref === l.ref))
      assertBotItemLinkRoom(held.length, new Set(fresh.map(linkWords)).size)
      return null
    }
    const outcome = await store.link(
      item.uid,
      links,
      writer.actor,
      startedBy,
      Date.now(),
      linkedAutomationFacts(context.runtime, links)
    )
    return writeResult(context, outcome, writer)
  }
})

/** Each linked automation's name and triggers, kept on the item for when it is gone. */
function linkedAutomationFacts(
  runtime: { showAutomation: (id: string) => Pick<Automation, 'id' | 'name' | 'on'> },
  links: readonly BotItemLinkInput[]
): ItemWaitFacts[] {
  return links.flatMap((link) => {
    if (link.kind !== 'automation') {
      return []
    }
    try {
      return [itemWaitFacts(runtime.showAutomation(link.ref))]
    } catch {
      // Already gone: the link keeps only its id, as before.
      return []
    }
  })
}

/** Who started each worker named, read only for a link to someone else's item. */
function startersOf(
  db: OrchestrationDb,
  links: readonly BotItemLinkInput[],
  bots: readonly Bot[]
): Record<string, string | null> {
  return Object.fromEntries(
    links.flatMap((link) =>
      link.kind === 'dispatch' ? [[link.ref, dispatchStarterBotId(db, link.ref, bots)]] : []
    )
  )
}
