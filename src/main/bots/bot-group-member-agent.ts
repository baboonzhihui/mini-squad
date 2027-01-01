// A bot moved to another agent answers its rooms there: its member chats start over on that agent,
// and the room history it is sent carries what was said before.
import type { Bot } from '../../shared/bot-types'
import {
  botGroupRoomMembers,
  type BotGroup,
  type BotGroupMember
} from '../../shared/bots/bot-group'
import { runKeyedSerializedOperation } from '../../shared/concurrency/keyed-serialized-operations'
import {
  isOrcaSessionId,
  type OrcaSessionId
} from '../../shared/agent-session/identity/orca-session-address'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { readAgentSessionRecordStore } from '../runtime/orchestration/addressing/session-lineage/structured-session-lineage'
import { getStructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { botTurns } from './bot-automation-sessions'
import { isBotAgentEnabled } from './bot-group-agent-enabled'
import { retireMembers, startMembers } from './bot-group-membership'
import { runtimeBotGroups, type BotGroupRuntime } from './bot-group-runtime'
import {
  sideChatBoundAutomations,
  sideChatOwesNoRunsOrAutomations,
  withoutBotHandover
} from './bot-side-chat-handover'

/** `groupId`'s members of `botIds` on their bots' current agents; run inside the room queue. One
 *  still at work, awaiting an in-chat answer, or owed a worker's report, keeps its chat until a later call. */
export async function settleMemberAgents(
  groups: BotGroupRuntime,
  groupId: string,
  botIds: readonly string[]
): Promise<BotGroup> {
  await groups.runtime.ensureStructuredAgentSessionHost().catch(() => undefined)
  const records = readAgentSessionRecordStore()
  const host = getStructuredAgentSessionHost()
  let group = groups.store.get(groupId)
  const pending = new Set(groups.store.pending().map(({ turn }) => turn.sessionId))
  for (const bot of groups.runtime.bots.list().filter(({ id }) => botIds.includes(id))) {
    // Keep a disabled bot's original member chat untouched until its engine is re-enabled.
    if (!isBotAgentEnabled(groups.runtime, bot.agent)) {
      continue
    }
    const stale = botGroupRoomMembers(group)
      .flat()
      .filter(({ botId, sessionId }) => {
        const provider = botId === bot.id ? records?.getRecord(sessionId)?.provider : undefined
        return (
          provider !== undefined &&
          provider !== bot.agent &&
          !pending.has(sessionId) &&
          !botTurns.running(sessionId) &&
          host?.readStatusSummary(sessionId)?.awaitsAnswer !== true &&
          owesNothing(groups.runtime, bot, sessionId)
        )
      })
    if (stale.length > 0) {
      group = await replaceMembers(groups, group, bot, stale)
    }
  }
  await moveFormerRoomItems(groups, group)
  return group
}

/** Moves open items from each room's former member sessions to its current member chats; retries on later calls if a previous move failed. */
async function moveFormerRoomItems(groups: BotGroupRuntime, group: BotGroup): Promise<void> {
  const rooms = [group, ...(group.threads ?? [])].filter(
    (room) => (room.formerSessionIds?.length ?? 0) > 0
  )
  if (rooms.length === 0 || !groups.runtime.botItems?.existingStore) {
    return
  }
  try {
    const store = await groups.runtime.botItems.existingStore()
    if (!store) {
      return
    }
    const root = (sessionId: string) => groups.runtime.botItems.chatRootOf(sessionId)
    const changed: { uid: string; ownerBotId: string }[] = []
    for (const room of rooms) {
      const fromRoots = [...new Set((room.formerSessionIds ?? []).map(root).filter(Boolean))]
      for (const member of room.members) {
        const toRoot = root(member.sessionId)
        const sources = fromRoots.filter((id) => id !== toRoot)
        if (sources.length === 0) {
          continue
        }
        const moved = await store.moveOpenChats(member.botId, sources, toRoot)
        for (const uid of moved.uids) {
          changed.push({ uid, ownerBotId: member.botId })
        }
      }
    }
    if (changed.length > 0) {
      groups.runtime.botItems.changed(changed)
    }
  } catch (error) {
    console.warn('[bot-groups] could not move open items to replaced member chats', error)
  }
}

function owesNothing(runtime: OrcaRuntimeService, bot: Bot, sessionId: string): boolean {
  const ids: OrcaSessionId[] = isOrcaSessionId(sessionId) ? [sessionId] : []
  const automations = runtime.listAutomations?.() ?? []
  const match = new Set([sessionId])
  return (
    sideChatBoundAutomations(automations, bot.id, match).length === 0 &&
    sideChatOwesNoRunsOrAutomations(runtime.getOrchestrationDb(), automations, bot.id, ids, match)
  )
}

async function replaceMembers(
  groups: BotGroupRuntime,
  group: BotGroup,
  bot: Bot,
  stale: readonly BotGroupMember[]
): Promise<BotGroup> {
  const fresh = await startMembers(
    groups,
    stale.map(() => bot)
  )
  const next = new Map(stale.map((member, index) => [member.sessionId, fresh[index]]))
  const swapped = (members: readonly BotGroupMember[]): BotGroupMember[] =>
    members.map((member) => ({ ...member, ...next.get(member.sessionId) }))
  // The room keeps the bot, so nothing of it goes to its Home Chat.
  const saved = await withoutBotHandover(bot.id, () =>
    retireMembers(groups, {
      ...group,
      members: swapped(group.members),
      ...(group.threads && {
        threads: group.threads.map((thread) => ({ ...thread, members: swapped(thread.members) }))
      })
    })
  )
  return groups.named(saved)
}

/** The bot was saved on another agent: every room it is in moves with it. */
export async function moveMembersToBotAgent(
  runtime: OrcaRuntimeService,
  botId: string
): Promise<void> {
  const groups = runtimeBotGroups(runtime)
  for (const group of groups.store.list()) {
    if (group.members.some((member) => member.botId === botId)) {
      // One group that can't move now doesn't hold the others; its next post tries again.
      await runKeyedSerializedOperation(groups.queues, group.id, () =>
        settleMemberAgents(groups, group.id, [botId])
      ).catch((error: unknown) =>
        console.warn("[bot-groups] could not move a member to its bot's new agent", error)
      )
    }
  }
}
