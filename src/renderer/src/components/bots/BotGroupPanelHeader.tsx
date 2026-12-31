// The top of a group's Items tab, in a bot header's shape: the group's own picture (its sidebar row's
// faces) opening its member list, its name, a counts-only line, then the filter, gear and more.
import { Suspense, useState } from 'react'
import { lazyWithRetry as lazy } from '@/app-shell/startup/lazy-with-retry'
import {
  Archive,
  ArchiveRestore,
  MoreHorizontal,
  Pin,
  PinOff,
  Settings,
  Trash2,
  Users
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { AgentIcon } from '@/components/agent/icons/AgentIcon'
import { useTranslate } from '@/i18n/use-translate'
import { useBotHostOffline } from '@/lib/bot-host-views'
import { restoreBotGroup, setBotGroupDirectEdit, setBotGroupKeep } from '@/lib/bot-group-catalog'
import { isBotGroupArchived } from '@/lib/bot-group-cleanup'
import { botErrorText } from './bot-presentation'
import type { Bot } from '../../../../shared/bot-types'
import type { BotGroup } from '../../../../shared/bots/bot-group'
import { BOT_GROUP_FACE_SLOT, botGroupFaces } from '../../../../shared/bots/bot-group-face-layout'
import { BotAvatar } from './BotAvatar'
import { BotGroupFaces } from './BotGroupFaces'
import { BotGroupMembersSection } from './BotGroupMembersSection'
import { openBotModelSettings, useBotModelDisplay } from './bot-model-summary'
import { useBotGroupMemberLaunch } from './bot-group-member-models-store'
import { useBotAgentDisabled } from './use-bot-agent-choices'
import { botQuietLine } from './BotPanelHeader'

const LazyBotGroupMembersDialog = lazy(() =>
  import('./BotGroupMembersDialog').then((module) => ({ default: module.BotGroupMembersDialog }))
)
import { useBotGroupCode } from './code/use-bot-group-code'
import { BotPanelHostLine } from './BotPanelHostLine'
import { useBotGroupArchive } from './use-bot-group-archive'
import { useBotGroupDelete } from './use-bot-group-delete'

/** The header's picture slot, a bot header's `size-9`. */
const PICTURE = 36
/** Members the menu lists before it scrolls. */
const MENU_ROWS = 6
/** Names the picture's label lists before "and N more". */
const NAMED = 3

function MemberRow({ bot, groupId }: { bot: Bot; groupId?: string }): React.JSX.Element {
  const t = useTranslate()
  const groupLaunch = useBotGroupMemberLaunch(groupId, bot.id)
  const model = useBotModelDisplay({ ...bot, launch: groupLaunch ?? bot.launch })
  const agentDisabled = useBotAgentDisabled(bot)
  return (
    <DropdownMenuItem onSelect={() => openBotModelSettings(bot)}>
      <BotAvatar bot={bot} className="size-7 shrink-0 rounded-full text-sm" />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5">
          <span className="truncate text-[13px] leading-5">{bot.name}</span>
          {agentDisabled ? (
            <span className="shrink-0 rounded bg-status-warning-background px-1 py-0.5 text-2xs leading-none text-status-warning-text">
              {t('bots.groups.panel.agentDisabled', 'Not installed')}
            </span>
          ) : null}
        </span>
        {bot.agent ? (
          <span className="flex items-center gap-1 truncate text-xs leading-4 text-muted-foreground">
            <AgentIcon agent={bot.agent} size={11} className="shrink-0" />
            <span className="min-w-0 truncate" title={model.fullLabel}>
              {model.compactLabel}
            </span>
          </span>
        ) : null}
      </span>
    </DropdownMenuItem>
  )
}

export function BotGroupPanelHeader({
  group,
  members,
  needsYou,
  working,
  next,
  now,
  filter
}: {
  group: BotGroup
  members: readonly Bot[]
  /** Every member's whole Needs you, as each one's own tab counts it. */
  needsYou: number
  working: number
  /** The members' soonest run, said while nothing waits or works. */
  next: { bot: Bot; at: number } | null
  now: number
  filter: React.ReactNode
}): React.JSX.Element {
  const t = useTranslate()
  // The group's own server, so an empty room still says it is down.
  const offline = useBotHostOffline(group.hostId)
  const [managing, setManaging] = useState(false)
  const deleteGroup = useBotGroupDelete()
  const archiveGroup = useBotGroupArchive()
  const archived = isBotGroupArchived(group)
  const kept = Boolean(group.keepFromCleanup)
  const hasGitProject = useBotGroupCode(group)?.isGit === true
  const directEdit = group.code?.directEdit === true
  const runAction = (action: () => Promise<unknown>): void => {
    void action().catch((error: unknown) => toast.error(botErrorText(error)))
  }
  const names = members.slice(0, NAMED).map((bot) => bot.name)
  const membersLabel =
    members.length > NAMED
      ? t('bots.groups.panel.membersMore', 'Members: {{names}} and {{count}} more', {
          names: names.join(', '),
          count: members.length - NAMED
        })
      : t('bots.groups.panel.membersNamed', 'Members: {{names}}', { names: names.join(', ') })
  const settingsLabel = t('bots.groups.panel.settings', 'Group settings…')
  const moreLabel = t('bots.panel.more', 'More')
  const needs = t('bots.connectors.needYou', '{{count}} need you', {
    count: needsYou,
    defaultValue_one: '{{count}} needs you'
  })
  const workingText = t('sidebar.agentSummary.stateCount.working', '{{count}} working', {
    count: working,
    defaultValue_one: '{{count}} working'
  })
  const idle = botQuietLine(
    { running: null, next: next ? { name: next.bot.name, at: next.at } : null },
    now
  )
  const line = (compact: boolean): React.ReactNode =>
    needsYou > 0 || working > 0 ? (
      <>
        {needsYou > 0 ? needs : null}
        {needsYou > 0 && working > 0 ? (
          <span className="@max-[284px]:hidden">{` · ${workingText}`}</span>
        ) : working > 0 ? (
          workingText
        ) : null}
      </>
    ) : idle.short === null || compact ? (
      (idle.short ?? idle.text)
    ) : (
      <>
        <span className="@max-[284px]:hidden">{idle.text}</span>
        <span className="hidden @max-[284px]:inline">{idle.short}</span>
      </>
    )
  const fullLine =
    needsYou > 0 && working > 0
      ? `${needs} · ${workingText}`
      : needsYou > 0
        ? needs
        : working > 0
          ? workingText
          : idle.text
  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-2.5 px-2 pb-1 pt-1 @max-[284px]:gap-1.5">
        <DropdownMenu>
          <Tooltip>
            <TooltipTrigger asChild>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  aria-label={membersLabel}
                  className="relative size-9 shrink-0 rounded-[9px] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring data-[state=open]:ring-1 data-[state=open]:ring-ring"
                >
                  {members.length > 0 ? (
                    <BotGroupFaces
                      faces={botGroupFaces(members, (bot) => bot.id, PICTURE / BOT_GROUP_FACE_SLOT)}
                      className="size-9"
                    />
                  ) : (
                    <span className="flex size-9 items-center justify-center rounded-full border border-dashed border-input text-muted-foreground">
                      <Users className="size-4" />
                    </span>
                  )}
                </button>
              </DropdownMenuTrigger>
            </TooltipTrigger>
            <TooltipContent side="bottom" align="start" sideOffset={4}>
              {t('bots.groups.panel.members', 'Members')}
            </TooltipContent>
          </Tooltip>
          <DropdownMenuContent align="start" className="w-64">
            <DropdownMenuLabel>
              {t('bots.groups.panel.membersCount', 'Members {{count}}', { count: members.length })}
            </DropdownMenuLabel>
            <div
              className="scrollbar-sleek overflow-y-auto"
              style={{ maxHeight: `${MENU_ROWS * 2.75}rem` }}
            >
              {members.map((bot) => (
                <MemberRow key={bot.id} bot={bot} groupId={group.id} />
              ))}
            </div>
          </DropdownMenuContent>
        </DropdownMenu>
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-semibold leading-5">{group.name}</div>
          <BotPanelHostLine hostId={group.hostId} offline={offline} title={fullLine}>
            {(compact) =>
              members.length > 0
                ? line(compact)
                : t('bots.groups.panel.noMembers', 'No bots in this group')
            }
          </BotPanelHostLine>
        </div>
        {filter}
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label={settingsLabel}
              onClick={() => setManaging(true)}
            >
              <Settings />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="bottom" sideOffset={4}>
            {settingsLabel}
          </TooltipContent>
        </Tooltip>
        <DropdownMenu>
          <Tooltip>
            <TooltipTrigger asChild>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon-sm" aria-label={moreLabel}>
                  <MoreHorizontal />
                </Button>
              </DropdownMenuTrigger>
            </TooltipTrigger>
            <TooltipContent side="bottom" sideOffset={4}>
              {moreLabel}
            </TooltipContent>
          </Tooltip>
          <DropdownMenuContent align="end">
            <DropdownMenuItem onSelect={() => setManaging(true)}>
              <Users />
              {t('bots.groups.manageMembersMenu', 'Manage members…')}
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            {archived ? (
              <DropdownMenuItem
                disabled={offline}
                onSelect={() => runAction(() => restoreBotGroup(group))}
              >
                <ArchiveRestore />
                {t('bots.groups.restoreMenu', 'Restore group')}
              </DropdownMenuItem>
            ) : (
              <DropdownMenuItem
                disabled={offline}
                onSelect={() => runAction(() => archiveGroup(group))}
              >
                <Archive />
                {t('bots.groups.archiveGroupMenu', 'Archive group…')}
              </DropdownMenuItem>
            )}
            <DropdownMenuItem
              disabled={offline}
              onSelect={() => runAction(() => setBotGroupKeep(group, !kept))}
            >
              {kept ? <PinOff /> : <Pin />}
              {kept
                ? t('bots.groups.unkeepMenu', 'Stop keeping')
                : t('bots.groups.keepMenu', 'Keep (skip auto-cleanup)')}
            </DropdownMenuItem>
            {hasGitProject ? (
              <DropdownMenuCheckboxItem
                checked={directEdit}
                disabled={offline || archived}
                onSelect={() => runAction(() => setBotGroupDirectEdit(group, !directEdit))}
              >
                {t('bots.groups.code.directEdit', 'Edit in the project folder directly')}
              </DropdownMenuCheckboxItem>
            ) : null}
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onSelect={() => void deleteGroup(group)}>
              <Trash2 />
              {t('bots.groups.deleteGroupMenu', 'Delete group…')}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        {managing ? (
          <Suspense fallback={null}>
            <LazyBotGroupMembersDialog group={group} onClose={() => setManaging(false)} />
          </Suspense>
        ) : null}
      </div>
      <BotGroupMembersSection members={members} groupId={group.id} />
    </div>
  )
}
