// A room member starts and merges its group's code changes. Only from the member's own chat: the
// verified caller decides which group, never a name it gives.
import { SquadRoomParams } from '../../../../shared/rpc-contract/squad-params'
import type { BotItemWriter } from './bots-items-caller'
import { closeBotItem } from './bots-items-write-methods'
import { writeResult, writerOf } from './bots-items-write-support'
import { defineMethod, InvalidArgumentError, type RpcContext } from '../core'
import { findGroupCopy, startGroupChanges } from '../../../bots/bot-group-copy'
import { groupChangesStartText, groupMergeText } from '../../../bots/bot-group-changes-text'
import { mergeGroupChanges, type MergeAsker } from '../../../bots/bot-group-merge'
import { mergeQuestion, readMergeAnswer } from '../../../bots/bot-group-merge-question'
import { runtimeBotGroups } from '../../../bots/bot-group-runtime'

const EVENTS_PAGE = 200

function roomOf(params: { callerSessionId?: string }, context: RpcContext) {
  const writer = writerOf(params, context)
  const groups = runtimeBotGroups(context.runtime)
  const found =
    groups.store.memberOf(writer.sessionId) ?? groups.store.memberOf(writer.actor.chatId)
  if (!found) {
    throw new InvalidArgumentError('This works only in a group, from one of its members.')
  }
  return { groups, groupId: found.group.id, writer }
}

function asksInChinese(context: RpcContext): boolean {
  const { uiLanguage } = context.runtime.requireStore().getSettings()
  const language =
    !uiLanguage || uiLanguage === 'system'
      ? Intl.DateTimeFormat().resolvedOptions().locale
      : uiLanguage
  return language.toLowerCase().startsWith('zh')
}

/** Asks on a to-do of the calling member's, whose card stays above the owner's message box. */
function askerFor(context: RpcContext, writer: BotItemWriter): MergeAsker {
  const store = context.runtime.botItems.store()
  return {
    async ask(kind, facts) {
      const ask = mergeQuestion(kind, { ...facts, chinese: asksInChinese(context) })
      const { uid } = await store.add(
        {
          title: ask.questions[0]!.prompt,
          status: 'working',
          links: [],
          ownerBotId: writer.bot.id,
          chatId: writer.actor.chatId,
          source: writer.source,
          actsForAccounts: writer.actsForAccounts
        },
        writer.actor
      )
      await writeResult(
        context,
        await store.set(uid, { status: 'needs_you', ask }, writer.actor),
        writer
      )
      const eventId = (await store.get(uid))?.questionEvent
      if (!eventId) {
        throw new Error('The question did not reach your owner. Try again.')
      }
      return { itemUid: uid, eventId }
    },
    async answer({ itemUid, eventId }) {
      const item = await store.get(itemUid)
      if (!item) {
        return { state: 'dropped' }
      }
      const answer = readMergeAnswer(await store.events(itemUid, eventId - 1, EVENTS_PAGE), eventId)
      const stillAsked = item.status === 'needs_you' && item.questionEvent === eventId
      return answer.state === 'waiting' && !stillAsked ? { state: 'dropped' } : answer
    },
    async settle({ itemUid }) {
      // Another member may have asked it: then it stays theirs to close.
      await closeBotItem(context, { item: itemUid }, 'done').catch((error: unknown) =>
        console.warn('[bot-groups] could not close an answered merge question', error)
      )
    }
  }
}

export const SQUAD_ROOM_METHODS = [
  defineMethod({
    name: 'squad.room.start',
    permission: 'workspace',
    share: 'not-shared',
    params: SquadRoomParams,
    handler: async (params, context) => {
      const { groups, groupId } = roomOf(params, context)
      const start = await startGroupChanges(groups, groupId)
      return { start, text: groupChangesStartText(start) }
    }
  }),
  defineMethod({
    name: 'squad.room.merge',
    permission: 'workspace',
    share: 'not-shared',
    params: SquadRoomParams,
    handler: async (params, context) => {
      const { groups, groupId, writer } = roomOf(params, context)
      if (params.check) {
        const handle = await findGroupCopy(groups, groups.store.get(groupId))
        if (
          !handle ||
          !(await groups.finalChecks.report(
            handle,
            groupId,
            params.check.head,
            params.check.result
          ))
        ) {
          throw new InvalidArgumentError(
            'This room has no complete check assigned for that commit at its current checkout.'
          )
        }
        return { text: `Recorded the complete check as ${params.check.result}.` }
      }
      const outcome = await mergeGroupChanges(groups, groupId, askerFor(context, writer))
      return { outcome, text: groupMergeText(outcome) }
    }
  })
]
