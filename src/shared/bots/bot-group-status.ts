import type { AgentStatusEntry } from '../agent-status/contracts/agent-status-types'
import { isAgentStatusFresh } from '../agent-status/contracts/agent-status-freshness'
import {
  applyAgentPaneActivityFlags,
  createAgentPaneActivityFlags,
  type WorktreeStatus
} from '../worktree/row-display/worktree-status-rollup'
import type { BotGroup } from './bot-group-schema'
import { botGroupRoomMembers } from './bot-group'
import { chatPaneKey } from '../agent-session/view/chat-pane-address'

type BotGroupDot = Extract<WorktreeStatus, 'permission' | 'working'> | null
type MemberStatus = Parameters<typeof applyAgentPaneActivityFlags>[1]

/** A group's dot from its members' sessions in every room it has, the original and each thread;
 *  their Homes and workspaces never count. */
export function botGroupStatus(
  group: Pick<BotGroup, 'members' | 'threads'>,
  statusByPaneKey: Pick<ReadonlyMap<string, AgentStatusEntry>, 'get'>,
  now: number
): BotGroupDot {
  return botGroupStatusOf(group, (paneKey) => {
    const entry = statusByPaneKey.get(paneKey)
    return entry && isAgentStatusFresh(entry, now) ? entry : undefined
  })
}

/** How many members answer in the group's rooms now, as its dot reads each one. */
export function botGroupWorkingCount(
  group: Pick<BotGroup, 'members' | 'threads'>,
  statusByPaneKey: Pick<ReadonlyMap<string, AgentStatusEntry>, 'get'>,
  now: number
): number {
  const members = botGroupRoomMembers(group).flat()
  return new Set(
    members.flatMap((member) =>
      botGroupStatus({ members: [member] }, statusByPaneKey, now) === 'working'
        ? [member.botId]
        : []
    )
  ).size
}

/** The same dot from any reader's live member statuses; a phone reads them off the host's rows. */
export function botGroupStatusOf(
  group: Pick<BotGroup, 'members' | 'threads'>,
  statusOf: (paneKey: string) => MemberStatus | undefined
): BotGroupDot {
  const flags = createAgentPaneActivityFlags()
  for (const { sessionId } of botGroupRoomMembers(group).flat()) {
    const entry = statusOf(chatPaneKey(sessionId))
    if (entry) {
      applyAgentPaneActivityFlags(flags, entry)
    }
  }
  // Needs-you beats any member's live work; passive background monitoring must not keep a finished group spinning.
  if (flags.hasPermission || flags.hasFailed || flags.hasUnconfirmed) {
    return 'permission'
  }
  return flags.hasLiveWorking ? 'working' : null
}
