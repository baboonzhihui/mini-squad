import { useMemo } from 'react'
import { GitBranch } from 'lucide-react'
import type { Bot } from '../../../../shared/bot-types'
import type { BotGroup } from '../../../../shared/bots/bot-group'
import { botGroupBoundProjectId, currentProjectId } from '../../../../shared/bots/bot-group-project'
import { useProjectIdByRepoId } from '../sidebar/worktree-list/listing/use-project-bot-group-rows'
import { useAppStore } from '@/store'
import { selectWorktreesByRepo } from '@/store/workspaces/catalog/workspace-record-fields'

export function useBotGroupBoundBranch(
  group: BotGroup | undefined,
  bots: readonly Bot[]
): string | null {
  const worktreesByRepo = useAppStore(selectWorktreesByRepo)
  const projectIdOfRepoId = useProjectIdByRepoId()
  return useMemo(() => {
    if (!group) {
      return null
    }
    const projectIds = new Set<string>()
    const boundProjectId = botGroupBoundProjectId(group, bots)
    if (boundProjectId) {
      projectIds.add(currentProjectId(boundProjectId, projectIdOfRepoId) ?? boundProjectId)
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
  }, [group, bots, projectIdOfRepoId, worktreesByRepo])
}

export function BotGroupHeaderBar({
  roomName,
  boundBranch
}: {
  roomName: string
  boundBranch: string | null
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
    </div>
  )
}
