import { useMemo } from 'react'
import { GitBranch } from 'lucide-react'
import { AgentIcon } from '@/components/agent/icons/AgentIcon'
import { useTranslate } from '@/i18n/use-translate'
import type { Bot } from '../../../../shared/bot-types'
import type { BotGroup } from '../../../../shared/bots/bot-group'
import { botGroupBoundProjectId } from '../../../../shared/bots/bot-group-project'
import { useAppStore } from '@/store'
import { selectWorktreesByRepo } from '@/store/workspaces/catalog/workspace-record-fields'
import { BotAvatar } from './BotAvatar'
import { openBotModelSettings, useBotModelDisplay } from './bot-model-summary'

export function useBotGroupBoundBranch(
  group: BotGroup | undefined,
  bots: readonly Bot[]
): string | null {
  const worktreesByRepo = useAppStore(selectWorktreesByRepo)
  return useMemo(() => {
    if (!group) {
      return null
    }
    const projectIds = new Set<string>()
    const boundProjectId = botGroupBoundProjectId(group, bots)
    if (boundProjectId) {
      projectIds.add(boundProjectId)
    } else {
      for (const member of group.members) {
        const bot = bots.find(
          (candidate) => candidate.id === member.botId && candidate.hostId === group.hostId
        )
        if (bot?.projectId) {
          projectIds.add(bot.projectId)
        }
      }
    }
    if (projectIds.size === 0) {
      return null
    }
    for (const worktrees of Object.values(worktreesByRepo)) {
      const matched = worktrees.find(
        (wt) => wt.projectId && projectIds.has(wt.projectId) && wt.isMainWorktree
      )
      if (matched?.branch) {
        return matched.branch.replace(/^refs\/heads\//, '')
      }
      const fallback = worktrees.find(
        (wt) => wt.projectId && projectIds.has(wt.projectId) && wt.branch
      )
      if (fallback?.branch) {
        return fallback.branch.replace(/^refs\/heads\//, '')
      }
    }
    return null
  }, [group, bots, worktreesByRepo])
}

function BotGroupHeaderMemberPill({ bot }: { bot: Bot }): React.JSX.Element {
  const t = useTranslate()
  const model = useBotModelDisplay(bot)
  const hint = t(
    'bots.groups.panel.openBotToChangeModel',
    'Click to open {{name}} and change model',
    {
      name: bot.name
    }
  )
  const summary = model.fullLabel ? `${bot.name} · ${model.fullLabel}` : bot.name
  const tooltip = `${summary} · ${hint}`

  return (
    <button
      type="button"
      onClick={() => openBotModelSettings(bot)}
      title={tooltip}
      aria-label={tooltip}
      className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-full border border-border/60 bg-muted/40 py-0.5 pl-1 pr-2 text-xs transition-colors hover:border-border hover:bg-accent/70 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
    >
      <BotAvatar bot={bot} className="size-5 shrink-0 rounded-full text-2xs" />
      <span className="max-w-24 truncate font-medium text-foreground">{bot.name}</span>
      {bot.agent ? (
        <span className="inline-flex max-w-36 items-center gap-1 truncate text-2xs text-muted-foreground">
          <AgentIcon agent={bot.agent} size={11} className="shrink-0" />
          <span className="truncate">{model.compactLabel}</span>
        </span>
      ) : null}
    </button>
  )
}

export function BotGroupHeaderBar({
  roomName,
  boundBranch,
  members
}: {
  roomName: string
  boundBranch: string | null
  members?: readonly Bot[]
}): React.JSX.Element {
  return (
    <div className="flex shrink-0 items-center gap-2 border-b border-border/60 px-4 py-2">
      <span className="shrink-0 truncate text-sm font-semibold text-foreground"># {roomName}</span>
      {boundBranch ? (
        <span className="inline-flex shrink-0 items-center gap-1 rounded-md border border-border/70 bg-muted/40 px-2 py-0.5 font-mono text-2xs text-muted-foreground">
          <GitBranch className="size-3 shrink-0" />
          <span className="max-w-44 truncate">{boundBranch}</span>
        </span>
      ) : null}
      {members && members.length > 0 ? (
        <div
          className="flex min-w-0 flex-1 items-center gap-1.5 overflow-x-auto scrollbar-none"
          data-testid="bot-group-header-members"
        >
          {members.map((bot) => (
            <BotGroupHeaderMemberPill key={bot.id} bot={bot} />
          ))}
        </div>
      ) : null}
    </div>
  )
}
