// How each group's work stands: its members' items in its rooms, paused hand-offs and running turns.
import type { Bot } from '../../shared/bot-types'
import { botGroupSessionIds, type BotGroup } from '../../shared/bots/bot-group'
import { botItemGroupOf, botItemStaleDays } from '../../shared/bots/bot-item-groups'
import type { BotItem } from '../../shared/bots/bot-items'
import { SQUAD_GROUP_NEEDS_MAX, type SquadGroupStatus } from '../../shared/bots/squad-group-status'
import { botTurns } from '../bots/bot-automation-sessions'
import { groupHandoffBreaker } from '../bots/bot-group-handoff-breaker'
import { runtimeBotGroups } from '../bots/bot-group-runtime'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { allOpenItems } from '../runtime/rpc/methods/bots-items-owner-reads'

type MemberItems = {
  bot: Pick<Bot, 'id' | 'itemsStale'>
  open: readonly BotItem[]
  done: number
  canceled: number
  lastClosedAt: number | null
}

export function squadGroupStatus(
  groupId: string,
  members: readonly MemberItems[],
  live: Pick<SquadGroupStatus, 'paused' | 'workingBotIds'> & { lastPostAt: number | null },
  now: number
): SquadGroupStatus {
  const counts = { needsYou: 0, working: 0, planned: 0, done: 0, total: 0 }
  const needs: (SquadGroupStatus['needs'][number] & { at: number })[] = []
  const activity = live.lastPostAt === null ? [] : [live.lastPostAt]
  for (const { bot, open, done, canceled, lastClosedAt } of members) {
    counts.done += done
    counts.total += open.length + done + canceled
    activity.push(...(lastClosedAt === null ? [] : [lastClosedAt]))
    for (const item of open) {
      activity.push(item.lastActivityAt)
      const group = botItemGroupOf(item, botItemStaleDays(bot.itemsStale), now)
      if (group === 'needs_you') {
        counts.needsYou += 1
        needs.push({
          uid: item.uid,
          botId: bot.id,
          title: item.title,
          question: item.question?.decisions?.[0]?.question ?? item.question?.gist ?? null,
          at: item.lastActivityAt
        })
      } else if (group === 'working') {
        counts.working += 1
      } else if (group === 'planned' || group === 'waiting') {
        counts.planned += 1
      }
    }
  }
  return {
    groupId,
    counts,
    needs: needs
      .toSorted((a, b) => a.at - b.at)
      .slice(0, SQUAD_GROUP_NEEDS_MAX)
      .map(({ at: _at, ...need }) => need),
    paused: live.paused,
    workingBotIds: live.workingBotIds,
    lastActivityAt: activity.length > 0 ? Math.max(...activity) : null
  }
}

async function memberItems(
  runtime: OrcaRuntimeService,
  bot: MemberItems['bot'],
  chatIds: readonly string[]
): Promise<MemberItems> {
  const store = runtime.botItems.store()
  const [open, closed] = await Promise.all([
    allOpenItems(store, bot.id, { chatIds }),
    store.list({ botId: bot.id, chatIds, statuses: ['done', 'canceled'], limit: 1 })
  ])
  return {
    bot,
    open: await runtime.botItems.views(open, true),
    done: closed.counts.done ?? 0,
    canceled: closed.counts.canceled ?? 0,
    lastClosedAt: closed.items[0]?.lastActivityAt ?? null
  }
}

/** The person's Continue is still owed: this run's breaker tripped, or a room's newest paused line
 *  from before a restart holds members back. */
function handoffsPaused(runtime: OrcaRuntimeService, group: BotGroup): boolean {
  if (groupHandoffBreaker.getGroupStatus(group.id).tripped) {
    return true
  }
  const { store } = runtimeBotGroups(runtime)
  return [undefined, ...(group.threads ?? []).map((thread) => thread.id)].some((threadId) => {
    const newest = store.roomMessages(group.id, threadId, 1)[0]
    return newest?.pausedHandoff !== undefined && newest.pausedHandoff.resumed !== true
  })
}

export async function readSquadGroupsStatus(
  runtime: OrcaRuntimeService
): Promise<SquadGroupStatus[]> {
  if (!runtime.bots.enabled()) {
    return []
  }
  const bots = runtime.bots.list()
  const now = Date.now()
  return Promise.all(
    runtimeBotGroups(runtime)
      .store.listing()
      .map(async (group) => {
        const rooms = [group, ...(group.threads ?? [])]
        const chatIds = [...new Set(botGroupSessionIds(rooms))]
        const members = bots.filter((bot) => rooms.some((room) => inRoom(room, bot)))
        return squadGroupStatus(
          group.id,
          await Promise.all(members.map((bot) => memberItems(runtime, bot, chatIds))),
          {
            paused: handoffsPaused(runtime, group),
            workingBotIds: members
              .filter((bot) =>
                rooms.some((room) =>
                  room.members.some(
                    (member) => member.botId === bot.id && botTurns.running(member.sessionId)
                  )
                )
              )
              .map((bot) => bot.id),
            lastPostAt: group.latest?.at ?? null
          },
          now
        )
      })
  )
}

function inRoom(room: Pick<BotGroup, 'members'>, bot: Pick<Bot, 'id'>): boolean {
  return room.members.some((member) => member.botId === bot.id)
}
