import {
  BotGroupCreate,
  BotGroupRead,
  BotGroupTurnRows,
  BotGroupSend,
  BotGroupUpdate,
  BotGroupStop,
  BotGroupDelete,
  BotGroupArchive,
  BotGroupRestore,
  BotGroupSetKeep,
  BotGroupSetDirectEdit,
  BotGroupCodeLeftRead,
  BotGroupDeletedRecords,
  BotGroupNewThread,
  BotGroupRenameThread,
  BotGroupReorder
} from '../../../../shared/bots/bot-group'
import { BotFailureError } from '../../../../shared/bots/bot-failure-copy'
import { BotGroupUsageQuerySchema } from '../../../../shared/bots/bot-group-usage'
import { readDeletedBotGroupRecords } from '../../../bots/bot-group-deleted-records'
import { readGroupCodeLeft, setGroupDirectEdit } from '../../../bots/bot-group-copy'
import { runtimeBotGroups } from '../../../bots/bot-group-runtime'
import { readBotGroupUsage } from '../../../bots/bot-group-usage'
import { defineMethod, type RpcContext } from '../core'

/** Rooms are run by their human owner, on the desktop or a paired device. */
export function assertBotGroupOwner(context: Pick<RpcContext, 'caller'>): void {
  if (context.caller?.kind === 'desktop' || context.caller?.kind === 'paired-device') {
    return
  }
  throw new Error(
    'Use the group chat as its human owner. Bots use the explicit question or handoff action.'
  )
}

/** Bots on other computers join or leave only from this computer's own window. */
function assertRemoteRosterCaller(
  context: Pick<RpcContext, 'caller' | 'runtime'>,
  remoteBots: readonly unknown[] | undefined
): void {
  if (remoteBots !== undefined && context.caller?.kind !== 'desktop') {
    throw new Error(
      `To add or remove bots from other computers, use ${context.runtime.readMachineName()}.`
    )
  }
}

export const BOT_GROUP_METHODS = [
  defineMethod({
    name: 'bots.groups.list',
    permission: 'workspace',
    share: 'not-shared',
    params: null,
    handler: (_params, { runtime }) => ({
      groups: runtime.bots.enabled() ? runtimeBotGroups(runtime).listing() : []
    })
  }),
  defineMethod({
    name: 'bots.groups.usage',
    permission: 'workspace',
    share: 'not-shared',
    params: BotGroupUsageQuerySchema,
    handler: async (query, context) => {
      assertBotGroupOwner(context)
      context.runtime.bots.assertEnabled()
      return readBotGroupUsage(context.runtime, query)
    }
  }),
  defineMethod({
    name: 'bots.groups.create',
    permission: 'workspace',
    share: 'not-shared',
    params: BotGroupCreate,
    handler: async (params, context) => {
      assertBotGroupOwner(context)
      assertRemoteRosterCaller(context, params.remoteBots)
      return { group: await runtimeBotGroups(context.runtime).create(params) }
    }
  }),
  defineMethod({
    name: 'bots.groups.update',
    permission: 'workspace',
    share: 'not-shared',
    params: BotGroupUpdate,
    handler: async (params, context) => {
      assertBotGroupOwner(context)
      assertRemoteRosterCaller(context, params.remoteBots)
      return { group: await runtimeBotGroups(context.runtime).update(params) }
    }
  }),
  defineMethod({
    name: 'bots.groups.reorder',
    permission: 'workspace',
    share: 'not-shared',
    params: BotGroupReorder,
    handler: (params, context) => {
      assertBotGroupOwner(context)
      context.runtime.bots.assertEnabled()
      const groups = runtimeBotGroups(context.runtime)
      groups.store.get(params.groupId)
      groups.store.setSidebarOrder(params.groupId, params.sidebarOrder)
      groups.changed()
      return { ok: true }
    }
  }),
  defineMethod({
    name: 'bots.groups.read',
    permission: 'workspace',
    share: 'not-shared',
    params: BotGroupRead,
    handler: async (params, context) => {
      assertBotGroupOwner(context)
      context.runtime.bots.assertEnabled()
      return runtimeBotGroups(context.runtime).read(params)
    }
  }),
  defineMethod({
    name: 'bots.groups.turnRows',
    permission: 'workspace',
    share: 'not-shared',
    params: BotGroupTurnRows,
    handler: async (params, context) => {
      assertBotGroupOwner(context)
      context.runtime.bots.assertEnabled()
      return {
        items: await runtimeBotGroups(context.runtime).turnRows(params, context.signal)
      }
    }
  }),
  defineMethod({
    name: 'bots.groups.send',
    permission: 'workspace',
    share: 'not-shared',
    params: BotGroupSend,
    handler: async (params, context) => {
      assertBotGroupOwner(context)
      if (params.threadId) {
        throw new BotFailureError('groupThreadsEnded')
      }
      return {
        message: await runtimeBotGroups(context.runtime).send(params, {
          local: context.caller?.kind === 'desktop'
        })
      }
    }
  }),
  defineMethod({
    name: 'bots.groups.stop',
    permission: 'workspace',
    share: 'not-shared',
    params: BotGroupStop,
    handler: async (params, context) => {
      assertBotGroupOwner(context)
      return {
        results: await runtimeBotGroups(context.runtime).stop(
          params.groupId,
          params.botId,
          params.threadId
        )
      }
    }
  }),
  defineMethod({
    name: 'bots.groups.newThread',
    permission: 'workspace',
    share: 'not-shared',
    params: BotGroupNewThread,
    // Why: older desktops and phones still offer it; they get a clear answer instead of an unknown method.
    handler: async () => {
      throw new BotFailureError('groupThreadsEnded')
    }
  }),
  defineMethod({
    name: 'bots.groups.renameThread',
    permission: 'workspace',
    share: 'not-shared',
    params: BotGroupRenameThread,
    handler: async (params, context) => {
      assertBotGroupOwner(context)
      context.runtime.bots.assertEnabled()
      return { group: await runtimeBotGroups(context.runtime).renameThread(params) }
    }
  }),
  defineMethod({
    name: 'bots.groups.delete',
    permission: 'workspace',
    share: 'not-shared',
    params: BotGroupDelete,
    handler: async (params, context) => {
      assertBotGroupOwner(context)
      await runtimeBotGroups(context.runtime).delete(params.groupId)
      return { deleted: true }
    }
  }),
  defineMethod({
    name: 'bots.groups.archive',
    permission: 'workspace',
    share: 'not-shared',
    params: BotGroupArchive,
    handler: async (params, context) => {
      assertBotGroupOwner(context)
      context.runtime.bots.assertEnabled()
      return { group: await runtimeBotGroups(context.runtime).archive(params.groupId) }
    }
  }),
  defineMethod({
    name: 'bots.groups.restore',
    permission: 'workspace',
    share: 'not-shared',
    params: BotGroupRestore,
    handler: async (params, context) => {
      assertBotGroupOwner(context)
      context.runtime.bots.assertEnabled()
      return { group: await runtimeBotGroups(context.runtime).restore(params.groupId) }
    }
  }),
  defineMethod({
    name: 'bots.groups.setKeep',
    permission: 'workspace',
    share: 'not-shared',
    params: BotGroupSetKeep,
    handler: async (params, context) => {
      assertBotGroupOwner(context)
      context.runtime.bots.assertEnabled()
      return {
        group: await runtimeBotGroups(context.runtime).setKeep(params.groupId, params.keep)
      }
    }
  }),
  defineMethod({
    name: 'bots.groups.setDirectEdit',
    permission: 'workspace',
    share: 'not-shared',
    params: BotGroupSetDirectEdit,
    handler: async (params, context) => {
      assertBotGroupOwner(context)
      context.runtime.bots.assertEnabled()
      const groups = runtimeBotGroups(context.runtime)
      return { code: await setGroupDirectEdit(groups, params.groupId, params.on) }
    }
  }),
  defineMethod({
    name: 'bots.groups.codeLeft',
    permission: 'workspace',
    share: 'not-shared',
    params: BotGroupCodeLeftRead,
    handler: async (params, context) => {
      assertBotGroupOwner(context)
      context.runtime.bots.assertEnabled()
      return { left: await readGroupCodeLeft(runtimeBotGroups(context.runtime), params.groupId) }
    }
  }),
  defineMethod({
    name: 'bots.groups.deletedRecords',
    permission: 'workspace',
    share: 'not-shared',
    params: BotGroupDeletedRecords,
    handler: async (_params, context) => {
      assertBotGroupOwner(context)
      context.runtime.bots.assertEnabled()
      const historyDirectory = context.runtime.requireStore().getProfileStorageDirectory?.()
      return {
        records: historyDirectory ? await readDeletedBotGroupRecords(historyDirectory) : []
      }
    }
  })
]
