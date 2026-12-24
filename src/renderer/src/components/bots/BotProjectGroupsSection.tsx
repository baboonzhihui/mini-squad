import React, { useMemo, useState } from 'react'
import { MessageSquare, Users } from 'lucide-react'
import { AgentStateDot } from '@/components/agent/status/AgentStateDot'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate } from '@/i18n/use-translate'
import { createAgentStatusEpochSelector } from '@/lib/agent-status/evidence/agent-status-epoch-selector'
import { useBots } from '@/lib/bot-catalog'
import { openBotGroupRoom } from '@/lib/bot-group-catalog'
import { useBotGroups } from '@/lib/bot-group-list'
import { botGroupRoomLabel } from '@/lib/bot-group-room-label'
import { cn } from '@/lib/class-names'
import { useAppStore } from '@/store'
import type { AppState } from '@/store/types'
import { selectFrontTab } from '@/store/slices/tabs/active-tab-selection'
import type { Bot } from '../../../../shared/bot-types'
import type { BotGroup, BotGroupMember } from '../../../../shared/bots/bot-group'
import { botGroupBoundProjectId } from '../../../../shared/bots/bot-group-project'
import { botGroupStatus } from '../../../../shared/bots/bot-group-status'
import { BotPanelSection } from './BotPanelSection'
import { openBotGroupMemberChat } from './bot-session-open'

type BotGroupChat = {
  group: BotGroup
  /** The room's tab: the group's id, or a thread's. */
  roomId: string
  threadId: string | undefined
  member: BotGroupMember
}

/** The bot's own chat in every room it is a member of: each group's original room, then its threads. */
function botGroupChats(groups: readonly BotGroup[], bot: Bot): BotGroupChat[] {
  return groups
    .filter((group) => group.hostId === bot.hostId)
    .flatMap((group) =>
      [{ id: undefined, members: group.members }, ...(group.threads ?? [])].flatMap((room) => {
        const member = room.members.find((candidate) => candidate.botId === bot.id)
        return member ? [{ group, roomId: room.id ?? group.id, threadId: room.id, member }] : []
      })
    )
}

const createMemberStatusSelector = () =>
  createAgentStatusEpochSelector((state: AppState, member: BotGroupMember) =>
    botGroupStatus({ members: [member] }, state.agentStatusByPaneKey, Date.now())
  )

function BotGroupChatRow({
  bot,
  chat,
  place
}: {
  bot: Bot
  chat: BotGroupChat
  /** Where the chat is from: the group's project, or a thread's group. */
  place: string
}): React.JSX.Element {
  const t = useTranslate()
  const { group, roomId, threadId, member } = chat
  const [selectStatus] = useState(createMemberStatusSelector)
  const status = useAppStore((state) => selectStatus(state, member))
  const active = useAppStore((state) => selectFrontTab(state)?.entityId === member.sessionId)
  const name = botGroupRoomLabel(group, threadId)
  const roomLabel = t('bots.projectGroups.openRoom', 'Open group chat')
  return (
    <div
      className={cn(
        'flex items-center gap-1 rounded-sm pr-1 transition-colors hover:bg-accent',
        active && 'bg-accent'
      )}
    >
      <button
        type="button"
        data-bot-group-chat={member.sessionId}
        aria-current={active ? 'page' : undefined}
        title={t('bots.projectGroups.openChat', "Open {{bot}}'s chat in {{group}}", {
          bot: bot.name,
          group: name
        })}
        className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-sm px-2 py-1 text-left focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
        onClick={() => void openBotGroupMemberChat(bot, member.sessionId)}
      >
        <span className="flex h-5 w-4 shrink-0 items-center justify-center">
          {status ? (
            <AgentStateDot state={status} />
          ) : (
            <MessageSquare className="size-3.5 text-muted-foreground" />
          )}
        </span>
        <span className="min-w-0 truncate text-[13px] leading-5 text-foreground">{name}</span>
        <span className="min-w-0 shrink truncate text-xs leading-5 text-muted-foreground">
          {place}
        </span>
      </button>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            variant="ghost"
            size="icon-xs"
            aria-label={roomLabel}
            onClick={() => void openBotGroupRoom(group, roomId, name)}
          >
            <Users />
          </Button>
        </TooltipTrigger>
        <TooltipContent side="bottom" sideOffset={4}>
          {roomLabel}
        </TooltipContent>
      </Tooltip>
    </div>
  )
}

/** The bot's groups, each opening its own chat there. */
export function BotProjectGroupsSection({ bot }: { bot: Bot }): React.JSX.Element | null {
  const t = useTranslate()
  const groups = useBotGroups()
  const bots = useBots()
  const projects = useAppStore((state) => state.projects)
  const chats = useMemo(() => botGroupChats(groups, bot), [groups, bot])
  if (chats.length === 0) {
    return null
  }
  const projectName = (group: BotGroup): string => {
    const projectId = botGroupBoundProjectId(group, bots)
    return (
      projects.find((project) => project.id === projectId)?.displayName ??
      t('bots.projectGroups.standalone', 'Standalone group')
    )
  }
  return (
    <BotPanelSection title={t('bots.projectGroups.title', 'Groups')}>
      {chats.map((chat) => (
        <BotGroupChatRow
          key={chat.member.sessionId}
          bot={bot}
          chat={chat}
          place={chat.threadId ? chat.group.name : projectName(chat.group)}
        />
      ))}
    </BotPanelSection>
  )
}
