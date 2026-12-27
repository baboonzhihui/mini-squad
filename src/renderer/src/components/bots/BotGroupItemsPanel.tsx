import React, { useEffect, useEffectEvent, useMemo, useState } from 'react'
import { ChevronRight, ListChecks } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { botRefKey, callBotRpc } from '@/lib/bot-hosts'
import { openBotGroup } from '@/lib/bot-group-catalog'
import { useNow } from '@/lib/window-activity/use-now'
import type { Bot } from '../../../../shared/bot-types'
import { botGroupSessionIds, type BotGroup } from '../../../../shared/bots/bot-group'
import { BOT_ITEM_GROUP_IDS, type BotItemFilter } from '../../../../shared/bots/bot-item-groups'
import type { BotItem } from '../../../../shared/bots/bot-items'
import { BotGroupPanelHeader } from './BotGroupPanelHeader'
import { botErrorMessage } from './bot-presentation'
import { BotGroupBreakerFooter } from './BotGroupBreakerFooter'
import { useBotGroupMembers } from './use-bot-group-members'
import { BotItemsFilterButton, botItemChatName } from './items/BotItemsFilter'
import { renderBotGroupItemsAllClear } from './items/BotItemsAllClear'
import { BotItemsList } from './items/BotItemsList'
import {
  BotGroupFacePicturesContext,
  useBotGroupFacePictures
} from './items/bot-group-face-pictures'
import { BotItemsLoading } from './items/BotItemsLoading'
import { BotItemsReadFailed } from './items/BotItemsReadFailed'
import { BotItemPane } from './items/BotItemPane'
import { useBotItemOpenRequest } from './items/bot-item-open'
import { botItemWalkReturnRow } from '../../../../shared/bots/bot-item-walk'
import { useBotItemWalk } from './items/use-bot-item-walk'
import { useBotItemBackFocus } from './items/use-bot-item-back-focus'
import { useBotGroupItems } from './use-bot-group-items'
import { useBotGroupLive } from './use-bot-group-live'
import { useRightSidebarGutterResize } from '@/components/right-sidebar/layout/right-sidebar-gutter-resize'

/** "Ana", "Ana or Bo", "Ana, Bo or Cy". */
function botNames(bots: readonly Bot[], t: Translate): string {
  const names = bots.map((bot) => bot.name)
  const last = names.pop()
  return names.length === 0
    ? (last ?? '')
    : t('bots.groups.items.orNames', '{{names}} or {{last}}', { names: names.join(', '), last })
}

// Each group's open item's member for the app session, beside the walk's own memory of the item: a
// workspace switch remounts the panel, and a paired member whose computer is offline is read only
// while held.
const heldByWalk = new Map<string, string>()

export function BotGroupItemsPanel({ group }: { group: BotGroup }): React.JSX.Element {
  const t = useTranslate()
  const walkKey = `group:${group.id}`
  const [heldKey, setHeldKey] = useState<string | null>(() => heldByWalk.get(walkKey) ?? null)
  useEffect(() => {
    if (heldKey === null) {
      heldByWalk.delete(walkKey)
    } else {
      heldByWalk.set(walkKey, heldKey)
    }
  }, [walkKey, heldKey])
  const members = useBotGroupMembers(group, heldKey)
  const groupChatIds = useMemo(
    () => [...new Set(botGroupSessionIds([group, ...(group.threads ?? [])]))],
    [group]
  )
  const [botIds, setBotIds] = useState<readonly string[] | null>(null)
  const [needsYouOnly, setNeedsYouOnly] = useState(false)
  const filter: BotItemFilter = useMemo(() => {
    // A member that left drops out of the filter.
    const shown = botIds?.filter((id) => members.some((bot) => bot.id === id)) ?? []
    return {
      chatIds: groupChatIds,
      botIds: shown.length > 0 ? shown : null,
      needsYou: needsYouOnly
    }
  }, [botIds, groupChatIds, members, needsYouOnly])
  const cleared: BotItemFilter = { chatIds: groupChatIds, botIds: null, needsYou: false }
  const [returnTo, setReturnTo] = useState<string | null>(null)
  const setFilter = (next: BotItemFilter): void => {
    setReturnTo(null)
    setBotIds(next.botIds)
    setNeedsYouOnly(next.needsYou)
  }
  const clock = useNow(60_000)
  const merged = useBotGroupItems(members, filter, clock)
  const live = useBotGroupLive(group)
  const facePictures = useBotGroupFacePictures()
  useEffect(() => facePictures.retain(members), [facePictures, members])
  const [openOwner, setOpenOwner] = useState<{ uid: string; botId: string } | null>(null)
  const walk = useBotItemWalk(merged.list, walkKey)
  const openItem = (uid: string, ownerBotId?: string): void => {
    setReturnTo(null)
    setOpenOwner(ownerBotId ? { uid, botId: ownerBotId } : null)
    walk.open(uid)
  }
  useBotItemOpenRequest(group, openItem)
  const back = (): void => {
    facePictures.retryFailed()
    setOpenOwner(null)
    const left = walk.close()
    const listed = BOT_ITEM_GROUP_IDS.flatMap((id) =>
      merged.list.groups[id].map((item) => item.uid)
    )
    setReturnTo(left ? botItemWalkReturnRow(left.walk, left.uid, listed) : null)
  }
  const scroll = React.useRef<HTMLDivElement | null>(null)
  const gutterResize = useRightSidebarGutterResize(scroll)
  const filteredBots = members.filter((bot) => filter.botIds?.includes(bot.id))
  const named = [
    ...(filteredBots.length > 0 ? [filteredBots.map((bot) => bot.name).join(', ')] : []),
    ...(filter.needsYou ? [t('bots.items.filter.needsYou', 'Needs you only')] : [])
  ].join(' · ')
  const openBot = walk.uid
    ? (merged.botOfUid(walk.uid) ??
      (openOwner?.uid === walk.uid
        ? (members.find((bot) => bot.id === openOwner.botId) ?? null)
        : null))
    : null
  // The open item's member stays read if its computer drops, so the item stays up offline.
  // Held from before a remount, its read may no longer hold the item (its kept list was let go, or
  // the item sits on a Closed page not read again): offline it can't, so it's let go, the item
  // closes as any no read holds, and the list stays usable.
  const heldLost =
    openBot === null && merged.reads.some((read) => read.offline && botRefKey(read.bot) === heldKey)
  const nextHeldKey = walk.uid === null || heldLost ? null : openBot ? botRefKey(openBot) : heldKey
  if (nextHeldKey !== heldKey) {
    setHeldKey(nextHeldKey)
  }
  useBotItemBackFocus(openBot !== null, scroll)
  // An item outside the loaded pages (an older Closed one) asks each member's computer whose it is
  // before falling back to the list.
  const { uid: openUid, close } = walk
  const unowned = openUid !== null && openBot === null && merged.ready
  const ownerAsked = openOwner?.uid === openUid
  // Read through effect events: `close` and `members` change on unrelated renders, and re-running
  // the effect on those would cancel and repeat every ask.
  const closeItem = useEffectEvent(() => void close())
  const memberHosts = useEffectEvent(() => [
    ...new Map(members.map((bot) => [bot.hostId, bot])).values()
  ])
  const memberOn = useEffectEvent((hostId: string, botId: string) =>
    members.some((bot) => bot.id === botId && bot.hostId === hostId)
  )
  useEffect(() => {
    if (!unowned || openUid === null) {
      return
    }
    const hosts = ownerAsked ? [] : memberHosts()
    if (hosts.length === 0) {
      closeItem()
      return
    }
    let waiting = hosts.length
    let live = true
    for (const host of hosts) {
      void callBotRpc<{ item: BotItem }>(host, 'bots.items.owner.show', {
        item: openUid,
        newest: true
      })
        .catch(() => null)
        .then((shown) => {
          if (!live) {
            return
          }
          waiting -= 1
          const botId = shown?.item.owner.botId ?? null
          // Only its own computer says whose an item is.
          if (botId !== null && memberOn(host.hostId, botId)) {
            live = false
            setOpenOwner({ uid: openUid, botId })
          } else if (waiting === 0) {
            closeItem()
          }
        })
    }
    return () => {
      live = false
    }
  }, [unowned, ownerAsked, openUid])
  const asking = merged.needs.length + merged.stoppedForSignIn.length > 0
  const rows = merged.shown.length > 0 || asking
  // Keep row placement stable until the group changes.
  const { placeOf, placed } = useMemo(() => {
    const groupIds = new Set(botGroupSessionIds([group, ...(group.threads ?? [])]))
    // A chat filter shows only the group's own chats, so then no row names another.
    const outsideGroup = (item: BotItem): boolean => !groupIds.has(item.chat.id)
    return {
      placeOf: (item: BotItem): string | null =>
        outsideGroup(item) ? botItemChatName(item.chat, t) : null,
      placed: outsideGroup
    }
  }, [group, t])
  // Offline says so elsewhere; the line leads the folded sections rather than trailing them.
  const allClear =
    merged.ready &&
    rows &&
    !named &&
    !asking &&
    !live.paused &&
    !merged.offline &&
    merged.list.groups.needs_you.length + merged.list.groups.working.length === 0
  const note = (): React.ReactNode => {
    if (members.length === 0) {
      return null
    }
    if (merged.failedRetry && !merged.ready) {
      return <BotItemsReadFailed onRetry={merged.failedRetry} />
    }
    if (!merged.ready) {
      return rows ? null : <BotItemsLoading />
    }
    if (rows) {
      return null
    }
    if (named) {
      return (
        <div className="flex flex-col items-center gap-2 px-6 py-12 text-center text-xs text-muted-foreground">
          <ListChecks className="size-5" />
          <b className="text-[13px] font-medium text-foreground">
            {filteredBots.length > 0
              ? filter.needsYou
                ? t('bots.groups.items.emptyBotsNeedsYou', 'Nothing from {{names}} needs you', {
                    names: botNames(filteredBots, t)
                  })
                : t('bots.groups.items.emptyBots', 'No items from {{names}}', {
                    names: botNames(filteredBots, t)
                  })
              : filter.needsYou
                ? t('bots.items.empty.needsYou', 'Nothing needs you.')
                : t('bots.items.empty.filtered', 'No items match.')}
          </b>
          <Button variant="outline" size="xs" onClick={() => setFilter(cleared)}>
            {t('bots.items.filter.clearAll', 'Clear filters')}
          </Button>
        </div>
      )
    }
    return (
      <div className="flex flex-col items-center gap-2 px-6 py-12 text-center text-xs text-muted-foreground">
        <ListChecks className="size-5" />
        <b className="text-[13px] font-medium text-foreground">
          {t('bots.groups.items.emptyTitle', 'No items from this group yet')}
        </b>
      </div>
    )
  }
  // The readers stay mounted in one place across list and item: the item's walk and bot come from them.
  return (
    <BotGroupFacePicturesContext.Provider value={facePictures}>
      {merged.readers}
      {walk.uid && openBot ? (
        <BotItemPane
          bot={openBot}
          uid={walk.uid}
          listed={merged.shown.find((item) => item.uid === walk.uid)}
          walk={walk}
          offline={merged.offline}
          onBack={back}
          named
        />
      ) : (
        <div className="flex min-h-0 flex-1 flex-col">
          <div
            data-bot-items-scroller=""
            tabIndex={-1}
            // The wider left padding is the sidebar's resize grab area, 4 px clear of every row.
            className="@container scrollbar-sleek flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto pl-3.5 pr-2 py-3 outline-none"
            {...gutterResize}
          >
            <BotGroupPanelHeader
              group={group}
              members={members}
              needsYou={merged.needsYou + (live.paused ? 1 : 0)}
              working={live.working}
              next={merged.next}
              now={clock}
              filter={
                members.length > 0 ? (
                  <BotItemsFilterButton
                    items={merged.shown}
                    filter={filter}
                    onFilter={setFilter}
                    group={{
                      bots: members.map((bot) => ({
                        bot,
                        count: merged.openCounts.get(bot.id) ?? 0
                      })),
                      cleared,
                      named: named || null
                    }}
                  />
                ) : null
              }
            />
            {live.paused ? (
              <button
                type="button"
                className="flex w-full items-center gap-2 rounded-lg border border-status-warning-border bg-status-warning-background px-3 py-2 text-left text-xs outline-none focus-visible:ring-1 focus-visible:ring-ring"
                onClick={() =>
                  void openBotGroup(group, live.pausedThreadId).catch((error: unknown) =>
                    toast.error(botErrorMessage(error))
                  )
                }
              >
                <span className="min-w-0 flex-1">自动交接已暂停，等你在对话里点“继续执行”。</span>
                <ChevronRight className="size-3.5 shrink-0" />
              </button>
            ) : null}
            <fieldset disabled={merged.offline} className="contents">
              {/* A member's kept rows show while its refresh failed: say so above them, with Retry. */}
              {merged.ready && merged.failedRetry ? (
                <BotItemsReadFailed stale onRetry={merged.failedRetry} />
              ) : null}
              {(() => {
                const { groups: itemGroups, closedTotal } = merged.list
                const workingCount = itemGroups.working.length
                const plannedCount = itemGroups.planned.length + itemGroups.waiting.length
                const needsYouCount = itemGroups.needs_you.length
                const doneCount = itemGroups.closed.filter((item) => item.status === 'done').length
                const totalCount =
                  needsYouCount +
                  workingCount +
                  plannedCount +
                  itemGroups.snoozed.length +
                  itemGroups.stale.length +
                  Math.max(closedTotal, itemGroups.closed.length)
                const progressPct =
                  totalCount > 0 ? Math.min(100, Math.round((doneCount / totalCount) * 100)) : 0
                return (
                  <div className="space-y-2 rounded-lg border border-border/60 bg-card/40 px-3 py-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-medium text-foreground">待办事项</span>
                      <span className="rounded-full bg-secondary px-2 py-0.5 font-mono text-[11px] text-muted-foreground">
                        {doneCount} / {totalCount}
                      </span>
                    </div>
                    {totalCount > 0 ? (
                      <>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-secondary">
                          <div
                            className="h-full rounded-full bg-status-success transition-all duration-300"
                            style={{ width: `${progressPct}%` }}
                          />
                        </div>
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] text-muted-foreground">
                          <span>进行中 {workingCount}</span>
                          <span>待开始 {plannedCount}</span>
                          {needsYouCount > 0 ? (
                            <span className="text-status-warning-text">待确认 {needsYouCount}</span>
                          ) : null}
                          <span>已完成 {doneCount}</span>
                        </div>
                      </>
                    ) : null}
                  </div>
                )
              })()}
              <BotItemsList
                cardLayout
                allClear={allClear ? renderBotGroupItemsAllClear(members) : null}
                bot={{
                  foldKey: `group:${group.id}`,
                  botOf: merged.botOf,
                  seenOf: merged.seenOf,
                  needBot: merged.needBot,
                  placeOf,
                  placed
                }}
                groups={merged.list.groups}
                seenEventId=""
                closedTotal={merged.list.closedTotal}
                onMoreClosed={merged.list.loadMoreClosed}
                staleDays={null}
                now={clock}
                focusUid={returnTo}
                onOpen={(item) => openItem(item.uid)}
                asks={{
                  needs: merged.needs,
                  stoppedForSignIn: merged.stoppedForSignIn,
                  itemOf: merged.itemOf
                }}
                offline={merged.offline}
                focusFallback={scroll}
                scroller={scroll}
              />
              {note()}
            </fieldset>
          </div>

          <BotGroupBreakerFooter
            group={group}
            memberCount={members.length}
            working={live.working}
          />
        </div>
      )}
    </BotGroupFacePicturesContext.Provider>
  )
}
