// The manager page's groups: each with its work, who is on it now, and what waits on the owner.
import { useMemo, useState } from 'react'
import { createAgentStatusEpochSelector } from '@/lib/agent-status/evidence/agent-status-epoch-selector'
import { useBots } from '@/lib/bot-catalog'
import { useBotGroups } from '@/lib/bot-group-list'
import { useAppStore } from '@/store'
import type { AppState } from '@/store/types'
import type { Bot } from '../../../../shared/bot-types'
import type { BotGroup } from '../../../../shared/bots/bot-group'
import { botGroupRoomMembers } from '../../../../shared/bots/bot-group'
import { botGroupStatus } from '../../../../shared/bots/bot-group-status'
import type { SquadGroupStatus } from '../../../../shared/bots/squad-group-status'
import { useSquadHostStatuses } from './squad-groups-status-store'

export type SquadNeed = {
  key: string
  group: BotGroup
  bot: Bot | null
  text: string
  /** The item to open; absent opens the group's room. */
  itemUid?: string
  /** The thread it is in; absent is the group's first room. */
  threadId?: string
}

export type SquadGroupView = {
  group: BotGroup
  members: Bot[]
  /** `null` while read, `unavailable` when its host could not say. */
  status: SquadGroupStatus | 'unavailable' | null
  working: Bot[]
  needs: SquadNeed[]
}

type LiveChats = { working: ReadonlySet<string>; waiting: ReadonlySet<string> }

function liveKey(group: BotGroup, botId: string): string {
  return `${group.hostId}/${group.id}/${botId}`
}

/** The member chats running or stopped on the owner now, as one string so an unchanged answer
 *  renders nothing. */
function liveChats(state: AppState, groups: readonly BotGroup[]): string {
  const now = Date.now()
  return groups
    .flatMap((group) =>
      botGroupRoomMembers(group)
        .flat()
        .flatMap((member) => {
          const status = botGroupStatus({ members: [member] }, state.agentStatusByPaneKey, now)
          return status ? [`${status}:${liveKey(group, member.botId)}`] : []
        })
    )
    .join('\n')
}

function parseLive(text: string): LiveChats {
  const named = (status: string) =>
    new Set(
      text
        .split('\n')
        .filter((line) => line.startsWith(`${status}:`))
        .map((line) => line.slice(status.length + 1))
    )
  return { working: named('working'), waiting: named('permission') }
}

export function squadGroupViews(
  groups: readonly BotGroup[],
  bots: readonly Bot[],
  statusOf: (group: BotGroup) => SquadGroupView['status'],
  live: LiveChats
): SquadGroupView[] {
  const views = groups.map((group): SquadGroupView => {
    const ids = new Set(botGroupRoomMembers(group).flatMap((room) => room.map((m) => m.botId)))
    const members = bots.filter((bot) => bot.hostId === group.hostId && ids.has(bot.id))
    const status = statusOf(group)
    const known = status === null || status === 'unavailable' ? null : status
    const key = `${group.hostId}/${group.id}`
    return {
      group,
      members,
      status,
      working: members.filter((bot) => live.working.has(liveKey(group, bot.id))),
      needs: [
        ...(known?.paused
          ? [
              {
                key: `${key}/paused`,
                group,
                bot: null,
                text: known.pausedNote ?? '自动交接已暂停，等你确认后继续',
                threadId: known.pausedThreadId
              }
            ]
          : []),
        ...(known?.needs ?? []).map((need) => ({
          key: `${key}/${need.uid}`,
          group,
          bot: members.find((bot) => bot.id === need.botId) ?? null,
          text: need.question ?? need.title,
          itemUid: need.uid
        })),
        ...members
          .filter((bot) => live.waiting.has(liveKey(group, bot.id)))
          .map((bot) => ({
            key: `${key}/${bot.id}/chat`,
            group,
            bot,
            text: '停下来了，等你授权或处理'
          }))
      ]
    }
  })
  const lastActivity = ({ group, status }: SquadGroupView): number =>
    (typeof status === 'object' && status?.lastActivityAt) || group.latest?.at || 0
  const rank = (view: SquadGroupView): number =>
    view.needs.length > 0 ? 0 : view.working.length > 0 ? 1 : 2
  return views.toSorted((a, b) => rank(a) - rank(b) || lastActivity(b) - lastActivity(a))
}

export function useSquadGroupViews(enabled = true): SquadGroupView[] {
  const groups = useBotGroups(enabled)
  const bots = useBots(enabled)
  const statuses = useSquadHostStatuses(enabled && groups.length > 0)
  const [selectLive] = useState(() => createAgentStatusEpochSelector(liveChats))
  const live = useAppStore((state) => selectLive(state, groups))
  return useMemo(
    () =>
      squadGroupViews(
        groups,
        bots,
        (group) => {
          const host = statuses.get(group.hostId)
          return host === undefined ? null : (host?.get(group.id) ?? 'unavailable')
        },
        parseLive(live)
      ),
    [bots, groups, live, statuses]
  )
}
