import { useMemo } from 'react'
import type { BotGroup } from '../../../../shared/bots/bot-group'
import { botGroupBoundProjectId } from '../../../../shared/bots/bot-group-project'
import { useBots } from '@/lib/bot-catalog'
import { useBotGroups } from '@/lib/bot-group-list'

/** Groups with no bound Project: they list in the projects section's top fallback area. */
export function useUnboundProjectGroups(): readonly BotGroup[] {
  const bots = useBots()
  const groups = useBotGroups()
  return useMemo(
    () => groups.filter((group) => botGroupBoundProjectId(group, bots) === undefined),
    [bots, groups]
  )
}
