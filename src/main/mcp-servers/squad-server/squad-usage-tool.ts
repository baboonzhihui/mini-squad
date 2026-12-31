// Tokens the groups' bots used, for an AI comparing one task or stretch of time with another.
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import {
  BOT_USAGE_RANGES,
  botUsageRangeStart,
  type BotGroupUsageReport
} from '../../../shared/bots/bot-group-usage'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import { answer, json } from './squad-window-input-tools'
import type { SquadCall } from './squad-window-tools'

/** Reading long chats takes a while on a slow disk. */
const READ_TIMEOUT_MS = 3 * 60_000

const moment = lazyZodSchema(() =>
  z.union([z.number().nonnegative(), z.string().min(1).max(64)]).optional()
)

const iso = (at: number): string => new Date(at).toISOString()

function epochMs(name: string, value: string | number): number {
  const at = typeof value === 'number' ? value : Date.parse(value)
  if (!Number.isFinite(at) || at < 0) {
    throw new Error(`${name} is not a time. Use ISO 8601, or Unix time in milliseconds.`)
  }
  return at
}

export function registerSquadUsageTool(server: McpServer, getCall: () => Promise<SquadCall>): void {
  server.registerTool(
    'squad_usage',
    {
      description: [
        "Read how many tokens groups' bots used, by group, bot and model, and by task. Numbers are the engines' own; null means there is no number, never 0, and gaps name the chats left out and why.",
        'A task is one message a person sent, with every hand-off, question and answer after it. Name a group to list its tasks, newest first, then pass two ids in `tasks` to compare them whole. unsorted is what no one task can claim: tasks and unsorted add up to the group. partial marks a task that began before the time asked for.',
        'To compare, use uncachedInputTokens (fresh input + cache writes), outputTokens, calls and durationMs (time bots worked, not time spent waiting for a person). cacheReadShare rises as a conversation gets longer, so a higher share does not mean fewer tokens.',
        'misses are calls, not the first of their conversation, with over 20,000 input tokens and less than half read from the cache; uncachedInputTokens there is what was sent again. Their reason is model-changed, idle (longer than the cache is kept), context-cut (the conversation was summed up or shortened) or unknown. starts sums the first call of each new conversation, by engine: divide by conversations for its size.'
      ].join('\n'),
      inputSchema: {
        group: z.string().optional().describe('A group, by name or id. All groups without it.'),
        thread: z
          .string()
          .optional()
          .describe('One of its threads, by title or id, or "main" for its first conversation.'),
        bot: z.string().optional().describe('Only this bot, by name or id.'),
        tasks: z
          .array(z.string().min(1).max(512))
          .min(1)
          .max(20)
          .optional()
          .describe(
            'Only these tasks, by id. Whole ones, whenever they ran, without a range or since.'
          ),
        range: z
          .enum(BOT_USAGE_RANGES)
          .optional()
          .describe('Calendar days up to now, today included. 7d without it, since or tasks.'),
        since: moment.describe('From this time instead of a range: ISO 8601 or Unix milliseconds.'),
        until: moment.describe('Up to this time, not included. Now without it.')
      },
      annotations: { readOnlyHint: true, openWorldHint: false }
    },
    ({ group, thread, bot, tasks, range, since, until }) =>
      answer(async () => {
        if (range !== undefined && since !== undefined) {
          throw new Error('Give either a range or since.')
        }
        const from =
          since !== undefined
            ? epochMs('since', since)
            : tasks && range === undefined
              ? 0
              : botUsageRangeStart(range ?? '7d')
        const report = await (
          await getCall()
        )<BotGroupUsageReport>(
          'aiAccess.usage',
          {
            ...(group === undefined ? {} : { group }),
            ...(thread === undefined ? {} : { thread }),
            ...(bot === undefined ? {} : { bot }),
            ...(tasks === undefined ? {} : { tasks }),
            since: from,
            ...(until === undefined ? {} : { until: epochMs('until', until) })
          },
          READ_TIMEOUT_MS
        )
        return json({
          ...report,
          since: iso(report.since),
          until: iso(report.until),
          groups: report.groups.map((entry) => ({
            ...entry,
            members: entry.members.map((member) => ({
              ...member,
              misses: member.misses?.map((miss) => ({ ...miss, at: iso(miss.at) })) ?? null
            })),
            ...(entry.tasks
              ? { tasks: entry.tasks.map((task) => ({ ...task, at: iso(task.at) })) }
              : {})
          }))
        })
      })
  )
}
