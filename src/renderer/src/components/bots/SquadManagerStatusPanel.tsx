import { useMemo } from 'react'
import { ChevronRight } from 'lucide-react'
import { toast } from 'sonner'
import { AgentIcon } from '@/components/agent/icons/AgentIcon'
import { Badge } from '@/components/ui/badge'
import { useBots } from '@/lib/bot-catalog'
import { openBotGroup } from '@/lib/bot-group-catalog'
import { botRefKey } from '@/lib/bot-hosts'
import { useAppStore } from '@/store'
import type { Bot } from '../../../../shared/bot-types'
import { botGroupFaces } from '../../../../shared/bots/bot-group-face-layout'
import { botGroupBoundProjectId } from '../../../../shared/bots/bot-group-project'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'
import { BotAvatar } from './BotAvatar'
import { BotGroupFaces } from './BotGroupFaces'
import { BotPanelSection } from './BotPanelSection'
import { botAgentLabel, botErrorMessage } from './bot-presentation'
import { openBotSettings } from './bot-settings-open'
import { openBotItem } from './items/bot-item-open'
import { groupsOfBot } from './squad-manager-cards'
import type { SquadGroupView, SquadNeed } from './squad-group-views'
import { useBotHostLabel } from './use-bot-host-label'
import { useBotAgentDisabled } from './use-bot-agent-choices'
import { useBotPanelFold } from './use-bot-panel-fold'
import { useSquadManagerProfile } from './squad-manager-profile-store'

const ROW_CLASS =
  'flex w-full min-w-0 items-center gap-2.5 px-3 py-2 text-left transition-colors hover:bg-accent/60 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring'
const CARD_CLASS = 'divide-y divide-border overflow-hidden rounded-xl border border-border bg-card'

function openNeed(need: SquadNeed): void {
  void openBotGroup(need.group).then(
    () => {
      if (need.itemUid) {
        openBotItem(need.group, need.itemUid, need.bot?.id)
      }
    },
    (error: unknown) => toast.error(botErrorMessage(error))
  )
}

function NeedRow({ need, view }: { need: SquadNeed; view: SquadGroupView }): React.JSX.Element {
  return (
    <button type="button" className={ROW_CLASS} onClick={() => openNeed(need)}>
      {need.bot ? (
        <BotAvatar bot={need.bot} className="size-7 shrink-0 rounded-lg text-xs" />
      ) : (
        <BotGroupFaces
          faces={botGroupFaces(view.members, (bot) => bot.id)}
          className="size-7 shrink-0"
          slot={28}
        />
      )}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-xs font-medium">
          {[need.group.name, need.bot?.name].filter(Boolean).join(' · ')}
        </span>
        <span className="line-clamp-2 text-xs text-muted-foreground">{need.text}</span>
      </span>
      <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />
    </button>
  )
}

function GroupWork({ view }: { view: SquadGroupView }): React.JSX.Element {
  const { status, working } = view
  if (status === null || status === 'unavailable') {
    return (
      <span className="block text-xs text-muted-foreground">
        {status === null ? '正在读取…' : '看不到状态：那台电脑没连上，或版本较旧'}
      </span>
    )
  }
  const { counts, paused, judging } = status
  const stopped = paused || judging
  return (
    <>
      {counts.total > 0 ? (
        <span className="my-1.5 block h-1 overflow-hidden rounded-full bg-secondary">
          <span
            className="block h-full rounded-full bg-status-success"
            style={{ width: `${Math.round((counts.done / counts.total) * 100)}%` }}
          />
        </span>
      ) : null}
      <span className="block text-xs text-muted-foreground tabular-nums">
        {counts.total > 0
          ? `进行中 ${counts.working} · 待开始 ${counts.planned} · 已完成 ${counts.done}`
          : '还没有待办'}
      </span>
      {stopped || working.length > 0 ? (
        <span className="block truncate text-xs">
          {paused ? <span className="text-status-warning-text">已暂停</span> : null}
          {judging ? <span className="text-muted-foreground">正在判断要不要继续</span> : null}
          {stopped && working.length > 0 ? ' · ' : null}
          {working.length > 0 ? (
            <span className="text-status-success">
              {working.map((bot) => bot.name).join('、')}正在工作
            </span>
          ) : null}
        </span>
      ) : null}
    </>
  )
}

function GroupRow({
  view,
  bots
}: {
  view: SquadGroupView
  bots: readonly Bot[]
}): React.JSX.Element {
  const { group, members } = view
  const projectId = botGroupBoundProjectId(group, bots)
  const project = useAppStore(
    (state) => state.projects.find((entry) => entry.id === projectId)?.displayName
  )
  const host = useBotHostLabel(group.hostId)
  return (
    <button
      type="button"
      className={ROW_CLASS}
      onClick={() =>
        void openBotGroup(group).catch((error: unknown) => toast.error(botErrorMessage(error)))
      }
    >
      <BotGroupFaces
        faces={botGroupFaces(members, (bot) => bot.id)}
        className="size-8 shrink-0 self-start"
        slot={32}
      />
      <span className="min-w-0 flex-1">
        <span className="flex min-w-0 items-center gap-1.5">
          <span className="truncate text-xs font-medium">{group.name}</span>
          {project ? (
            <Badge variant="compactMuted" className="min-w-0 shrink">
              <span className="truncate">{project}</span>
            </Badge>
          ) : null}
          {group.hostId !== LOCAL_EXECUTION_HOST_ID && host ? (
            <Badge variant="hostContext">{host}</Badge>
          ) : null}
          <span className="ml-auto shrink-0 text-xs text-muted-foreground">
            {members.length} 个成员
          </span>
        </span>
        <GroupWork view={view} />
      </span>
    </button>
  )
}

function BotStatusRow({
  bot,
  groups
}: {
  bot: Bot
  groups: readonly SquadGroupView['group'][]
}): React.JSX.Element {
  const agentDisabled = useBotAgentDisabled(bot)
  return (
    <button type="button" className={ROW_CLASS} onClick={() => openBotSettings(bot.id)}>
      <BotAvatar bot={bot} className="size-6 shrink-0 rounded-md text-xs" />
      <span className="min-w-0 flex-1 truncate text-xs font-medium">{bot.name}</span>
      {bot.paused ? <span className="shrink-0 text-xs text-muted-foreground">已暂停</span> : null}
      {agentDisabled ? (
        <span className="shrink-0 rounded bg-status-warning-background px-1 py-0.5 text-2xs leading-none text-status-warning-text">
          未安装
        </span>
      ) : null}
      {bot.agent ? (
        <span className="shrink-0" title={botAgentLabel(bot.agent)}>
          <AgentIcon agent={bot.agent} size={14} />
          <span className="sr-only">{botAgentLabel(bot.agent)}</span>
        </span>
      ) : null}
      <span className="w-12 shrink-0 text-right text-xs text-muted-foreground tabular-nums">
        {groupsOfBot(bot, groups).length} 个群
      </span>
    </button>
  )
}

/** How every group stands, and the bots; nothing here changes a group's work. */
export function SquadManagerStatusPanel({
  views
}: {
  views: readonly SquadGroupView[]
}): React.JSX.Element {
  const bots = useBots()
  const groups = useMemo(() => views.map((view) => view.group), [views])
  const needs = views.flatMap((view) => view.needs.map((need) => ({ need, view })))
  const { name: managerName } = useSquadManagerProfile()
  const groupsFold = useBotPanelFold('squad-manager', 'manager-groups')
  const botsFold = useBotPanelFold('squad-manager', 'manager-bots')
  return (
    <div className="scrollbar-sleek min-h-0 flex-1 space-y-4 overflow-y-auto p-3">
      {needs.length > 0 ? (
        <BotPanelSection title="需要你处理" summary={needs.length}>
          <div className={CARD_CLASS}>
            {needs.map(({ need, view }) => (
              <NeedRow key={need.key} need={need} view={view} />
            ))}
          </div>
        </BotPanelSection>
      ) : null}
      <BotPanelSection title="群组" summary={groups.length} fold={groupsFold}>
        {groups.length > 0 ? (
          <div className={CARD_CLASS}>
            {views.map((view) => (
              <GroupRow key={`${view.group.hostId}/${view.group.id}`} view={view} bots={bots} />
            ))}
          </div>
        ) : (
          <p className="px-2 py-1 text-xs text-muted-foreground">
            还没有群组。告诉{managerName}你要做什么，它会帮你挑 Bot 建群。
          </p>
        )}
      </BotPanelSection>
      <BotPanelSection title="Bot" summary={bots.length} fold={botsFold}>
        {bots.length > 0 ? (
          <div className={CARD_CLASS}>
            {bots.map((bot) => (
              <BotStatusRow key={botRefKey(bot)} bot={bot} groups={groups} />
            ))}
          </div>
        ) : (
          <p className="px-2 py-1 text-xs text-muted-foreground">
            还没有 Bot。让{managerName}新建一个，或在左侧 Bot 列表里添加。
          </p>
        )}
      </BotPanelSection>
    </div>
  )
}
