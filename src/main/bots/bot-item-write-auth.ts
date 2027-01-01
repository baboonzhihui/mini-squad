// Who may edit, comment on, attach links to, close, or reassign an item.
import {
  isOpenBotItemStatus,
  type BotItemActor,
  type BotItemStatus
} from '../../shared/bots/bot-items'
import { BotItemError } from './bot-item-error'
import type { BotItemGroupAuthority, BotItemLinkInput } from './bot-items-input'
import type { BotItemReassignTarget, BotItemRecord } from './bot-items-schema'

function isInGroupScope(
  item: Pick<BotItemRecord, 'chatId'>,
  groupAuthority: BotItemGroupAuthority | undefined
): boolean {
  return groupAuthority !== undefined && groupAuthority.chatIds.includes(item.chatId)
}

function sameGroupRefusal(item: Pick<BotItemRecord, 'number'>): BotItemError {
  return new BotItemError(
    'not_owner',
    `Item ${item.number} belongs to another member of this group. Reassign it to yourself first with \`orca bot item reassign ${item.number} --to bot:me\` (or \`update_todos\` reassign) to edit or close it, or ask its owner.`
  )
}

/** The owner-write rules readable from the item alone: its bot's (or this group's lead), and open unless this reopens it. */
export function assertBotItemOwnerWrite(
  item: BotItemRecord,
  actor: BotItemActor,
  reopenTo?: BotItemStatus,
  groupAuthority?: BotItemGroupAuthority
): void {
  if (actor.kind === 'bot' && actor.botId !== item.ownerBotId) {
    if (isInGroupScope(item, groupAuthority)) {
      if (groupAuthority!.role !== 'lead') {
        throw sameGroupRefusal(item)
      }
    } else {
      throw new BotItemError(
        'not_owner',
        `Item ${item.number} belongs to another bot. Read it, or ask its bot.`
      )
    }
  }
  assertBotItemOpen(item, reopenTo)
}

/** Checks whether a bot may comment on `item`; returns true when it is the `--for` maker. */
export function assertBotItemCommentAllowed(
  item: BotItemRecord,
  actor: Extract<BotItemActor, { kind: 'bot' }>,
  groupAuthority?: BotItemGroupAuthority
): boolean {
  const maker = actor.botId !== item.ownerBotId && actor.botId === item.madeBy?.botId
  if (actor.botId === item.ownerBotId || maker) {
    return maker
  }
  if (isInGroupScope(item, groupAuthority)) {
    if (groupAuthority!.role === 'lead') {
      return false
    }
    throw sameGroupRefusal(item)
  }
  throw new BotItemError(
    'not_owner',
    `Item ${item.number} belongs to another bot. Read it, or ask its bot.`
  )
}

/** Checks whether a bot or owner may reassign `item` before resolving its target (same rules as the transaction). */
export function assertBotItemReassignPreflight(
  item: BotItemRecord,
  actor: BotItemActor,
  groupAuthority?: BotItemGroupAuthority
): void {
  if (actor.kind !== 'bot') {
    if (!isOpenBotItemStatus(item.status)) {
      throw new BotItemError(
        'item_closed',
        `Item ${item.number} is ${item.status}; reopen it before reassigning.`
      )
    }
    return
  }
  if (actor.botId !== item.ownerBotId) {
    if (!isInGroupScope(item, groupAuthority)) {
      throw new BotItemError(
        'not_owner',
        `Item ${item.number} belongs to another bot. Read it, or ask its bot.`
      )
    }
    if (!isOpenBotItemStatus(item.status)) {
      throw new BotItemError(
        'item_closed',
        `Item ${item.number} is ${item.status}; reopen it before reassigning.`
      )
    }
    if (groupAuthority!.role === 'member' && item.assigneeKind === 'owner') {
      throw new BotItemError(
        'not_owner',
        `Item ${item.number} is assigned to your owner, so another group member cannot take it over. Ask your owner or its bot.`
      )
    }
    return
  }
  assertBotItemOpen(item)
}

/** Full reassign authorization check used by both RPC preflight and the write transaction. */
export function assertBotItemReassignAllowed(
  item: BotItemRecord,
  actor: BotItemActor,
  target: BotItemReassignTarget,
  groupAuthority?: BotItemGroupAuthority
): void {
  assertBotItemReassignPreflight(item, actor, groupAuthority)
  if (actor.kind !== 'bot' || actor.botId === item.ownerBotId) {
    return
  }
  if (target.kind !== 'bot') {
    throw new BotItemError(
      'not_owner',
      `Item ${item.number} belongs to another member of this group, so you can only reassign it to a current member of this group.`
    )
  }
  if (!groupAuthority!.memberBotIds.includes(target.botId)) {
    throw new BotItemError(
      'invalid_argument',
      `Item ${item.number} belongs to another member of this group, so it can only be reassigned to a current member of this group.`
    )
  }
}

/** Links on an open item: any agent attaches its own work (workers it started, PRs, URLs, files) to
 *  any item here; only the item's own agent links another's workers. */
export function assertBotItemAttach(
  item: BotItemRecord,
  actor: BotItemActor,
  links: readonly BotItemLinkInput[],
  startedBy: (dispatchId: string) => string | null
): void {
  if (actor.kind === 'bot' && actor.botId !== item.ownerBotId) {
    const other = links.find(
      (link) => link.kind === 'dispatch' && startedBy(link.ref) !== actor.botId
    )
    if (other) {
      throw new BotItemError(
        'not_owner',
        `Item ${item.number} belongs to another bot: link only workers you started, not dispatch:${other.ref}.`
      )
    }
    if (!isOpenBotItemStatus(item.status)) {
      throw new BotItemError('item_closed', `Item ${item.number} is closed. Ask its bot.`)
    }
    return
  }
  assertBotItemOpen(item)
}

function assertBotItemOpen(item: BotItemRecord, reopenTo?: BotItemStatus): void {
  if (isOpenBotItemStatus(item.status)) {
    return
  }
  const closed = item.status === 'done' ? 'done' : 'canceled'
  if (reopenTo !== 'planned' && reopenTo !== 'working') {
    throw new BotItemError(
      'item_closed',
      `Item ${item.number} is ${closed}; reopen it with \`--status planned\` or \`--status in-progress\`, or comment on it.`
    )
  }
}
