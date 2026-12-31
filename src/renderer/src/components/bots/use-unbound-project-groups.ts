import { useMemo } from 'react'
import type { BotGroup } from '../../../../shared/bots/bot-group'
import { botGroupBoundProjectId, currentProjectId } from '../../../../shared/bots/bot-group-project'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'
import { useAppStore } from '@/store'
import { useProjectIdByRepoId } from '../sidebar/worktree-list/listing/use-project-bot-group-rows'
import { useBots } from '@/lib/bot-catalog'
import { useBotGroups } from '@/lib/bot-group-list'
import { isBotGroupArchived } from '@/lib/bot-group-cleanup'

/** Groups with no bound Project, or one that was removed: they list in the projects section's top fallback area. */
export function useUnboundProjectGroups(): readonly BotGroup[] {
  const bots = useBots()
  const groups = useBotGroups()
  const projectIdOfRepoId = useProjectIdByRepoId()
  // Before the projects load, every binding would look removed.
  const loaded = useAppStore((state) => state.workspaceSessionReady) || projectIdOfRepoId.size > 0
  return useMemo(
    () =>
      groups.filter((group) => {
        if (isBotGroupArchived(group)) {
          return false
        }
        const bound = botGroupBoundProjectId(group, bots)
        return (
          bound === undefined ||
          (loaded &&
            group.hostId === LOCAL_EXECUTION_HOST_ID &&
            currentProjectId(bound, projectIdOfRepoId) === undefined)
        )
      }),
    [bots, groups, loaded, projectIdOfRepoId]
  )
}
