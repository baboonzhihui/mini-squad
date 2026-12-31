import {
  botUsageMissTotal,
  sumBotUsage,
  sumBotUsageMisses,
  type BotGroupUsage,
  type BotUsageShare,
  type BotUsageTask
} from '../../shared/bots/bot-group-usage'
import { ellipsizeCodeUnits } from '../../shared/text/surrogate-safe-text-slice'
import type { BotGroupRuntime } from './bot-group-runtime'
import { spansDuration } from './bot-group-task-spans'
import { callsMisses, callsTokens, type MemberCalls } from './bot-group-usage-member-sums'

const TASK_TEXT_LENGTH = 160

export function usageTasks(
  { store }: { store: Pick<BotGroupRuntime['store'], 'message'> },
  members: readonly MemberCalls[],
  window: { since: number; until: number },
  asked: ReadonlySet<string> | undefined
): BotUsageTask[] {
  const ids = new Set(asked)
  for (const { calls, spans } of members) {
    for (const { taskId } of calls) {
      if (taskId) {
        ids.add(taskId)
      }
    }
    for (const { taskId, from, to } of spans) {
      if (taskId && to >= window.since && from < window.until) {
        ids.add(taskId)
      }
    }
  }
  return [...ids]
    .flatMap((id): BotUsageTask[] => {
      const post = store.message(id)
      if (!post) {
        return []
      }
      const spans = members.flatMap((member) => member.spans.filter((span) => span.taskId === id))
      const shares = members.flatMap((member): BotUsageShare[] => {
        const calls = member.calls.filter((call) => call.taskId === id)
        const own = member.spans.filter((span) => span.taskId === id)
        if (calls.length === 0 && own.length === 0) {
          return []
        }
        const tokens = callsTokens(calls, !own.some(({ chatId }) => member.unreadChats.has(chatId)))
        return [
          {
            botId: member.botId,
            name: member.name,
            tokens,
            misses: tokens && botUsageMissTotal(callsMisses(calls)),
            durationMs: spansDuration(own, window)
          }
        ]
      })
      return [
        {
          id,
          threadId: post.threadId ?? null,
          at: post.createdAt,
          text: ellipsizeCodeUnits(post.text.replaceAll(/\s+/g, ' ').trim(), TASK_TEXT_LENGTH),
          ...(post.automationRun ? { automation: true } : {}),
          ...(post.createdAt < window.since ? { partial: true } : {}),
          tokens: sumBotUsage(shares.map((share) => share.tokens)),
          misses: sumBotUsageMisses(shares.map((share) => share.misses)),
          durationMs: spansDuration(spans, window),
          members: shares.toSorted(
            (left, right) =>
              (right.tokens?.uncachedInputTokens ?? -1) - (left.tokens?.uncachedInputTokens ?? -1)
          )
        }
      ]
    })
    .toSorted((left, right) => right.at - left.at)
}

/** The calls no one task can claim. */
export function unsortedUsage(members: readonly MemberCalls[]): BotGroupUsage['unsorted'] {
  const calls = members.flatMap((member) => member.calls.filter((call) => call.taskId === null))
  return { tokens: callsTokens(calls, true), misses: botUsageMissTotal(callsMisses(calls)) }
}
