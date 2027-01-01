// `bots.items.reassign` and `bots.items.owner.reassign` RPC handlers.
import {
  botItemGroupAuthority,
  roomChatOf,
  roomChatOfItem
} from '../../../bots/bot-group-room-chat'
import { isBotGroupMemberSession } from '../../../../shared/bots/bot-group'
import { runtimeBotGroups } from '../../../bots/bot-group-runtime'
import { botItemEventId, isOpenBotItemStatus } from '../../../../shared/bots/bot-items'
import type { Bot } from '../../../../shared/bot-types'
import {
  BotItemsOwnerReassign,
  BotItemsReassign
} from '../../../../shared/rpc-contract/bots-items-params'
import { noteBotItemWrite } from '../../../bots/bot-item-chat-notes'
import { BotItemError } from '../../../bots/bot-item-error'
import { botHomeFolder } from '../../../bots/bot-home'
import { assertBotItemVersion } from '../../../bots/bot-items-edits'
import type { BotItemGroupAuthority } from '../../../bots/bot-items-input'
import type { BotItemReassignTarget, BotItemRecord } from '../../../bots/bot-items-schema'
import {
  assertBotItemReassignAllowed,
  assertBotItemReassignPreflight
} from '../../../bots/bot-item-write-auth'
import { botHomeMailSession } from '../../../bots/bot-mail-chat'
import { isBotOwnChat } from '../../../bots/bot-own-chat'
import { actingTeammateOf } from '../../../bots/team-share/bot-share-chats'
import { SHARE_BY_BOT } from '../../../../shared/bots/bot-share-rpc-methods'
import { readAgentSessionRecordStore } from '../../orchestration/addressing/session-lineage/structured-session-lineage'
import type { OrcaRuntimeService } from '../../orca-runtime'
import { defineMethod, type RpcContext } from '../core'
import { assertItemsOfBot, ownerActor } from './bots-items-owner-person'
import { botNamed, resolveItem, writerOf } from './bots-items-write-support'
import { botChatAddress } from './orchestration/messaging/bot-chat-address'
import { botItemsForClient } from './bots-items-waiting-compat'

const WORKER_REF = /^(dispatch:|orca_session_id:|term_|ctx_)/i
function fail(code: BotItemError['code'], msg: string): never {
  throw new BotItemError(code, msg)
}

async function resolveBotReassignTarget(
  runtime: OrcaRuntimeService,
  item: BotItemRecord,
  bot: Bot,
  requestedChat?: string,
  writerSessionId?: string,
  crossMemberGroupAuthority?: BotItemGroupAuthority
): Promise<Extract<BotItemReassignTarget, { kind: 'bot' }>> {
  if (requestedChat === undefined && bot.id === item.ownerBotId) {
    return { kind: 'bot', botId: bot.id, name: bot.name }
  }
  const roomChat =
    roomChatOfItem(runtime, item.chatId, bot.id) ?? roomChatOf(runtime, writerSessionId, bot.id)
  if (crossMemberGroupAuthority && requestedChat === undefined && !roomChat) {
    fail(
      'invalid_argument',
      `Item ${item.number} belongs to another member of this group, so it can only be reassigned to a current member of its room.`
    )
  }
  const raw =
    requestedChat !== undefined
      ? await botChatAddress(runtime, `bot:${bot.id}`, requestedChat)
      : (roomChat ?? (await botHomeMailSession(runtime, bot)))
  const sid = raw.replace(/^orca_session_id:/, '')
  if (requestedChat !== undefined) {
    const s = readAgentSessionRecordStore()
    const rec = s?.getRecord(sid)
    if (!s || !rec || !isBotOwnChat(rec, runtime.getOrchestrationDb(), s)) {
      fail(
        'invalid_argument',
        'Items can only be reassigned to a bot chat, never an ephemeral worker.'
      )
    }
  }
  const { botItems } = runtime
  const root = (id: string) => botItems.chatRootOf(id)
  const chatId = root(sid)
  if (crossMemberGroupAuthority && !crossMemberGroupAuthority.chatIds.includes(chatId)) {
    fail(
      'invalid_argument',
      `Item ${item.number} belongs to another member of this group, so it must stay in this group's chats.`
    )
  }
  const source = botItems.chatSource(bot, chatId, root, botItems.chatTitleOf(chatId))
  return { kind: 'bot', botId: bot.id, name: bot.name, chatId, source }
}

async function runReassign(
  context: RpcContext,
  item: BotItemRecord,
  target: BotItemReassignTarget,
  actor: Parameters<ReturnType<OrcaRuntimeService['botItems']['store']>['reassign']>[2],
  base: { note?: string; expectedVersion?: number },
  writerSessionId?: string,
  groupAuthority?: BotItemGroupAuthority
) {
  const { runtime } = context
  const groups =
    writerSessionId && isBotGroupMemberSession(writerSessionId) && target.kind === 'bot'
      ? runtimeBotGroups(runtime)
      : null
  const liveOperation =
    groups && writerSessionId
      ? groups.captureLiveOperation(writerSessionId).catch(() => null)
      : null
  const store = runtime.botItems.store()
  const metaOf = (id: string, fromOwner: boolean) => {
    const b = runtime.bots.list().find((e) => e.id === id)
    const dir = target.kind === 'bot' && target.botId !== id && b?.folder ? botHomeFolder(b) : ''
    const name = !fromOwner && b ? { fromBotName: b.name } : {}
    return { fromBotId: id, ...name, ...(dir ? { fromBotFolder: dir } : {}) }
  }
  const same =
    target.kind === 'owner'
      ? item.assigneeKind === 'owner'
      : !item.assigneeKind &&
        item.ownerBotId === target.botId &&
        (!target.chatId || item.chatId === target.chatId)
  const first = same ? { fromBotId: '' } : metaOf(item.ownerBotId, item.assigneeKind === 'owner')
  let out = await store.reassign(
    item.uid,
    target,
    actor,
    { ...base, ...first },
    Date.now(),
    groupAuthority
  )
  if (out.retryOwnerBotId) {
    const stale = target.kind === 'bot' && !target.chatId && out.retryOwnerBotId !== target.botId
    const next = stale ? null : { ...base, ...metaOf(out.retryOwnerBotId, false) }
    out = next
      ? await store.reassign(item.uid, target, actor, next, Date.now(), groupAuthority)
      : out
    if (out.retryOwnerBotId) {
      fail('item_changed', 'This item changed while reassigning it; try again.')
    }
  }
  if (out.unchanged) {
    const [shown] = botItemsForClient(await runtime.botItems.views([item]), context)
    return { item: shown!, eventId: null, unchanged: true as const }
  }
  const updated = (await store.get(item.uid)) ?? item
  if (writerSessionId) {
    runtime.botItems.numbers.saw(updated.number)
  }
  const prev = out.previousOwnerBotId
  const moved = prev && prev !== updated.ownerBotId
  runtime.botItems.changed(moved ? [{ uid: updated.uid, ownerBotId: prev }, updated] : [updated])
  const [shown] = botItemsForClient(await runtime.botItems.views([updated]), context)
  if (writerSessionId && out.eventId !== null) {
    await noteBotItemWrite(store, writerSessionId, updated, out.eventId, shown!.links)
  }
  if (out.eventId !== null && target.kind === 'bot') {
    await runtime.botItems.sendOwedMail()
    const targetRoomChat =
      groups && writerSessionId ? roomChatOf(runtime, writerSessionId, target.botId) : undefined
    const woke =
      actor.kind !== 'bot' || actor.botId !== target.botId || actor.chatId !== updated.chatId
    if (
      groups &&
      liveOperation &&
      woke &&
      targetRoomChat &&
      runtime.botItems.chatRootOf(targetRoomChat) === updated.chatId
    ) {
      const operationId = await liveOperation
      if (operationId) {
        groups.noteMailed(operationId, target.botId)
      }
    }
  }
  return { item: shown!, eventId: out.eventId === null ? null : botItemEventId(out.eventId) }
}

const REASSIGN = defineMethod({
  name: 'bots.items.reassign',
  permission: 'workspace',
  share: 'not-shared',
  params: BotItemsReassign,
  handler: async (params, context) => {
    const { runtime } = context
    const writer = writerOf(params, context)
    const groupAuthority = botItemGroupAuthority(runtime, writer)
    const item = await resolveItem(runtime.botItems.store(), params.item)
    assertBotItemReassignPreflight(item, writer.actor, groupAuthority)
    assertBotItemVersion(item, params.expectedVersion)
    const to = params.to.trim()
    if (WORKER_REF.test(to)) {
      fail(
        'invalid_argument',
        'Items can only be reassigned to a bot (bot:<name>) or to owner, never an ephemeral worker. Keep workers as dispatch: links.'
      )
    }
    const crossMemberGroupAuthority = item.ownerBotId !== writer.bot.id ? groupAuthority : undefined
    let target: BotItemReassignTarget = { kind: 'owner' }
    if (to.toLowerCase() === 'owner') {
      if (params.chat !== undefined) {
        fail('invalid_argument', '--chat goes with a bot target, not owner.')
      }
      assertBotItemReassignAllowed(item, writer.actor, target, groupAuthority)
    } else {
      const targetBot = botNamed(to, writer.bot, runtime.bots.list())
      if (
        crossMemberGroupAuthority &&
        !crossMemberGroupAuthority.memberBotIds.includes(targetBot.id)
      ) {
        fail(
          'invalid_argument',
          `Item ${item.number} belongs to another member of this group, so it can only be reassigned to a current member of this group.`
        )
      }
      if (targetBot.id !== writer.bot.id && targetBot.paused) {
        fail(
          'invalid_argument',
          `${targetBot.name} is paused, so reassigning to it cannot wake it until its owner unpauses it.`
        )
      }
      target = await resolveBotReassignTarget(
        runtime,
        item,
        targetBot,
        params.chat,
        writer.sessionId,
        crossMemberGroupAuthority
      )
      assertBotItemReassignAllowed(item, writer.actor, target, groupAuthority)
    }
    return runReassign(
      context,
      item,
      target,
      writer.actor,
      { note: params.note, expectedVersion: params.expectedVersion },
      writer.sessionId,
      groupAuthority
    )
  }
})

const OWNER_REASSIGN = defineMethod({
  name: 'bots.items.owner.reassign',
  permission: 'workspace',
  share: SHARE_BY_BOT,
  params: BotItemsOwnerReassign,
  handler: async (params, context) => {
    const actor = ownerActor(context)
    const { runtime } = context
    const item = await resolveItem(runtime.botItems.store(), params.item)
    assertItemsOfBot(params.botId, [item])
    if (!isOpenBotItemStatus(item.status)) {
      fail('item_closed', `Item ${item.number} is ${item.status}; reopen it before reassigning.`)
    }
    const { assignee } = params
    let target: BotItemReassignTarget = { kind: 'owner' }
    if (assignee.kind === 'bot') {
      const share = actingTeammateOf(context)
      if (share && assignee.botId !== share.botId) {
        return fail('not_found', 'No such bot on this computer.')
      }
      const bot = runtime.bots.list().find((e) => e.id === assignee.botId)
      if (!bot) {
        return fail('invalid_argument', 'No such bot on this computer.')
      }
      target = await resolveBotReassignTarget(runtime, item, bot)
    }
    return runReassign(context, item, target, actor, { note: params.note })
  }
})

export const BOT_ITEMS_REASSIGN_METHODS = [REASSIGN, OWNER_REASSIGN]
