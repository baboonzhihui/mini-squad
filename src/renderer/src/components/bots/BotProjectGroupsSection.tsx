import React, { useEffect, useMemo, useState } from 'react'
import { ChevronDown, ChevronRight, ExternalLink } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import { useBots } from '@/lib/bot-catalog'
import { useBotGroups } from '@/lib/bot-group-list'
import { openBotGroup } from '@/lib/bot-group-catalog'
import type { Bot } from '../../../../shared/bot-types'
import type { BotGroup } from '../../../../shared/bots/bot-group'
import { botGroupBoundProjectId } from '../../../../shared/bots/bot-group-project'
import { BotGroupMemberExecutionTrace } from './BotGroupMemberExecutionTrace'
import { useBotProjectGroupFocus } from './bot-project-group-focus'

function projectPathForGroup(
  projectId: string | undefined,
  projects: readonly { id: string; sourceRepoIds: string[]; members?: { repoId?: string }[] }[],
  repos: readonly { id: string; path: string }[]
): string | null {
  if (!projectId) {
    return null
  }
  const project = projects.find((candidate) => candidate.id === projectId)
  if (!project) {
    return null
  }
  const repoId =
    project.sourceRepoIds[0] ?? project.members?.find((member) => member.repoId)?.repoId
  return repoId ? (repos.find((repo) => repo.id === repoId)?.path ?? null) : null
}

/** An employee's project groups, each row opening that group's real execution detail in place. */
export function BotProjectGroupsSection({ bot }: { bot: Bot }): React.JSX.Element | null {
  const t = useTranslate()
  const groups = useBotGroups()
  const bots = useBots()
  const projects = useAppStore((s) => s.projects)
  const repos = useAppStore((s) => s.repos)
  const focusedGroupId = useBotProjectGroupFocus(bot.hostId, bot.id)
  const [expandedId, setExpandedId] = useState<string | null>(null)
  const memberGroups = useMemo(
    () => groups.filter((group) => group.members.some((member) => member.botId === bot.id)),
    [groups, bot.id]
  )
  useEffect(() => {
    if (focusedGroupId && memberGroups.some((group) => group.id === focusedGroupId)) {
      setExpandedId(focusedGroupId)
    }
  }, [focusedGroupId, memberGroups])
  if (memberGroups.length === 0) {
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
    <section
      className="px-0.5 pt-2"
      data-bot-project-groups={bot.id}
      aria-label={t('bots.projectGroups.title', 'Project groups')}
    >
      <div className="px-2 pb-1 text-xs font-medium text-muted-foreground">
        {t('bots.projectGroups.title', 'Project groups')}
      </div>
      <div className="flex flex-col gap-1">
        {memberGroups.map((group) => {
          const expanded = expandedId === group.id
          const projectId = botGroupBoundProjectId(group, bots)
          const path = projectPathForGroup(projectId, projects, repos)
          return (
            <div
              key={`${group.hostId}/${group.id}`}
              className="rounded-md border border-border/60 bg-card/40"
            >
              <div className="flex items-center gap-1 px-1.5 py-1">
                <button
                  type="button"
                  className="flex min-w-0 flex-1 items-center gap-1.5 rounded-sm p-1 text-left text-xs outline-none hover:bg-sidebar-accent focus-visible:ring-[3px] focus-visible:ring-ring/50"
                  aria-expanded={expanded}
                  onClick={() => setExpandedId(expanded ? null : group.id)}
                >
                  {expanded ? (
                    <ChevronDown className="size-3 shrink-0 text-muted-foreground" />
                  ) : (
                    <ChevronRight className="size-3 shrink-0 text-muted-foreground" />
                  )}
                  <span className="min-w-0 flex-1 truncate">
                    <span className="font-medium text-foreground">{group.name}</span>
                    <span className="ml-1.5 text-2xs text-muted-foreground">
                      {projectName(group)}
                      {path ? ` · ${path}` : ''}
                    </span>
                  </span>
                </button>
                <Button
                  type="button"
                  variant="ghost"
                  size="xs"
                  className={cn('shrink-0')}
                  onClick={() => void openBotGroup(group)}
                >
                  <ExternalLink className="size-3" />
                  {t('bots.projectGroups.openGroup', 'Open group')}
                </Button>
              </div>
              {expanded ? <BotGroupMemberExecutionTrace bot={bot} group={group} /> : null}
            </div>
          )
        })}
      </div>
    </section>
  )
}
