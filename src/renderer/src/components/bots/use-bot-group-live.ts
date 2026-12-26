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
} {
  const [selectWorking] = useState(createWorkingSelector)
  const working = useAppStore((state) => selectWorking(state, group))
  const paused = useSquadHostStatuses(true).get(group.hostId)?.get(group.id)?.paused === true
  return { working, paused }
}
