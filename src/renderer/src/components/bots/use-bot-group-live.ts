// How a group's work stands right now, for its own panel: the same readings its sidebar row and the
// manager use, so the three never disagree.
import { useState } from 'react'
import { createAgentStatusEpochSelector } from '@/lib/agent-status/evidence/agent-status-epoch-selector'
import { useAppStore } from '@/store'
import type { AppState } from '@/store/types'
import type { BotGroup } from '../../../../shared/bots/bot-group'
import { botGroupWorkingCount } from '../../../../shared/bots/bot-group-status'
import { useSquadHostStatuses } from './squad-groups-status-store'

const createWorkingSelector = () =>
  createAgentStatusEpochSelector((state: AppState, group: Pick<BotGroup, 'members' | 'threads'>) =>
    botGroupWorkingCount(group, state.agentStatusByPaneKey, Date.now())
  )

export function useBotGroupLive(group: BotGroup): {
  /** Members answering in this group. */
  working: number
  /** Automatic hand-offs wait for the owner's Continue. */
  paused: boolean
  /** The thread they wait in; absent is the group's first room. */
  pausedThreadId?: string
} {
  const [selectWorking] = useState(createWorkingSelector)
  const working = useAppStore((state) => selectWorking(state, group))
  const status = useSquadHostStatuses(true).get(group.hostId)?.get(group.id)
  return { working, paused: status?.paused === true, pausedThreadId: status?.pausedThreadId }
}
