// What a group's members used between two moments, in all, by bot and by task.
import type { BotGroup } from '../../shared/bots/bot-group'
import {
  botUsageMissTotal,
  mergeBotUsageGaps,
  sumBotUsage,
  sumBotUsageMisses,
  type BotGroupUsage,
  type BotGroupUsageQuery,
  type BotGroupUsageReport
} from '../../shared/bots/bot-group-usage'
import {
  SESSION_USAGE_CALL,
  type SessionUsageRequest,
  type SessionUsageResponse
} from '../../shared/agent-usage/session-usage'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { invokeHostUsageAnalytics } from '../usage/host-usage-analytics'
import { memberUsage, type MemberCall, type MemberCalls } from './bot-group-usage-member-sums'
import { usageMembersOf, type MemberChats } from './bot-group-usage-members'
import { unsortedUsage, usageTasks } from './bot-group-usage-task-sums'
import { BotGroupUsageTasks } from './bot-group-usage-tasks'
import { runtimeBotGroups, type BotGroupRuntime } from './bot-group-runtime'
import { taskOfCall } from './bot-group-task-spans'

type Window = { since: number; until: number }

/** The tasks asked for, by their group; naming any other line is an error, not an empty answer. */
function askedTasks(groups: BotGroupRuntime, taskIds: readonly string[]): Map<string, Set<string>> {
  const asked = new Map<string, Set<string>>()
  for (const id of taskIds) {
    const message = groups.store.message(id)
    if (message?.author.kind !== 'owner') {
      throw new Error(`There is no task "${id}".`)
    }
    asked.set(message.groupId, (asked.get(message.groupId) ?? new Set()).add(id))
  }
  return asked
}

function readCalls(chats: MemberChats, results: SessionUsageResponse): MemberCalls {
  const gaps = [...chats.lost]
  const calls: MemberCall[] = []
  const unreadChats = new Set(chats.lostChatIds)
  let read = false
  chats.sources.forEach(({ agent, chatIds }, index) => {
    const result = results[index]
    if (!result || 'gap' in result) {
      gaps.push({ agent, reason: result?.gap ?? 'unreadable', chats: 1 })
      chatIds.forEach((id) => unreadChats.add(id))
      return
    }
    read = true
    for (const call of result.calls) {
      calls.push({ ...call, agent, chatIds })
    }
  })
  return { ...chats, calls, gaps, read, unreadChats, spans: [] }
}

/** Names each call's task, and when each bot worked on which. */
async function sortByTask(
  groups: BotGroupRuntime,
  groupId: string,
  members: readonly MemberCalls[],
  since: number
): Promise<void> {
  const tasks = new BotGroupUsageTasks(groups, groupId)
  for (const member of members) {
    // A subagent still at work can have started before the window.
    const from = member.calls.reduce(
      (first, call) => (call.subagent ? Math.min(first, call.threadAt) : first),
      since
    )
    const spans = new Map(
      await Promise.all(
        member.chatIds.map(async (id) => [id, await tasks.spans(id, from)] as const)
      )
    )
    member.spans = [...spans].flatMap(([chatId, own]) => own.map((span) => ({ ...span, chatId })))
    for (const call of member.calls) {
      const own = call.chatIds
        .flatMap((id) => spans.get(id) ?? [])
        .toSorted((left, right) => left.from - right.from)
      call.taskId = taskOfCall(own, call)
    }
  }
}

function groupUsage(
  groups: BotGroupRuntime,
  group: BotGroup,
  members: readonly MemberCalls[],
  window: Window,
  asked: ReadonlySet<string> | undefined,
  sorted: boolean
): BotGroupUsage {
  const used = members.map(memberUsage)
  return {
    id: group.id,
    name: group.name,
    tokens: sumBotUsage(used.map((member) => member.tokens)),
    misses: sumBotUsageMisses(used.map((member) => botUsageMissTotal(member.misses))),
    members: used,
    gaps: mergeBotUsageGaps(used.flatMap((member) => member.gaps)),
    ...(sorted ? { tasks: usageTasks(groups, members, window, asked) } : {}),
    ...(sorted && !asked ? { unsorted: unsortedUsage(members) } : {})
  }
}

export async function readBotGroupUsage(
  runtime: OrcaRuntimeService,
  query: BotGroupUsageQuery
): Promise<BotGroupUsageReport> {
  const window: Window = { since: query.since, until: query.until ?? Date.now() }
  const groups = runtimeBotGroups(runtime)
  await runtime.ensureStructuredAgentSessionHost().catch(() => undefined)
  const asked = query.taskIds && askedTasks(groups, query.taskIds)
  const listed = query.groupId
    ? [groups.store.get(query.groupId)]
    : asked
      ? [...asked.keys()].map((id) => groups.store.get(id))
      : groups.store.list()
  const found = listed.map((group) => ({ group, chats: usageMembersOf(runtime, group, query) }))
  const request: SessionUsageRequest = {
    sources: found.flatMap(({ chats }) =>
      chats.flatMap(({ sources }) => sources.map(({ agent, nativeId }) => ({ agent, nativeId })))
    ),
    ...window
  }
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: The host's own usage service answers this call with one result per source.
  const results = (
    request.sources.length > 0
      ? await invokeHostUsageAnalytics({ method: SESSION_USAGE_CALL, params: request })
      : []
  ) as SessionUsageResponse
  const sorted = query.groupId !== undefined || asked !== undefined
  let at = 0
  const reports: BotGroupUsage[] = []
  for (const { group, chats } of found) {
    let members = chats.map((member) =>
      readCalls(member, results.slice(at, (at += member.sources.length)))
    )
    const tasks = asked && (asked.get(group.id) ?? new Set<string>())
    if (sorted) {
      await sortByTask(groups, group.id, members, window.since)
    }
    if (tasks) {
      const wanted = (taskId: string | null | undefined): boolean =>
        typeof taskId === 'string' && tasks.has(taskId)
      members = members
        .map((member) => ({
          ...member,
          calls: member.calls.filter((call) => wanted(call.taskId)),
          spans: member.spans.filter((span) => wanted(span.taskId))
        }))
        .filter((member) => member.calls.length > 0 || member.spans.length > 0)
    }
    reports.push(groupUsage(groups, group, members, window, tasks, sorted))
  }
  return {
    ...window,
    tokens: sumBotUsage(reports.map((report) => report.tokens)),
    misses: sumBotUsageMisses(reports.map((report) => report.misses)),
    groups: reports
  }
}
