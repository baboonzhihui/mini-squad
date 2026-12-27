// Tokens the groups' bots used, for an AI comparing one stretch of time with another.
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
      description:
        "Read how many tokens groups' bots used, with cache reads, by group and by bot and model. Numbers are the engines' own. inputTokens is fresh + cache read + cache write; cacheReadShare is cache reads over inputTokens. null means the engine gave no number, never 0; gaps name the chats left out and why.",
      inputSchema: {
        group: z.string().optional().describe('A group, by name or id. All groups without it.'),
        thread: z
          .string()
          .optional()
          .describe('One of its threads, by title or id, or "main" for its first conversation.'),
        bot: z.string().optional().describe('Only this bot, by name or id.'),
        range: z
          .enum(BOT_USAGE_RANGES)
          .optional()
          .describe('Calendar days up to now, today included. 7d without it or since.'),
        since: moment.describe('From this time instead of a range: ISO 8601 or Unix milliseconds.'),
        until: moment.describe('Up to this time, not included. Now without it.')
      },
      annotations: { readOnlyHint: true, openWorldHint: false }
    },
    ({ group, thread, bot, range, since, until }) =>
      answer(async () => {
        if (range !== undefined && since !== undefined) {
          throw new Error('Give either a range or since.')
        }
        const from =
          since === undefined ? botUsageRangeStart(range ?? '7d') : epochMs('since', since)
        const report = await (
          await getCall()
        )<BotGroupUsageReport>(
          'aiAccess.usage',
          {
            ...(group === undefined ? {} : { group }),
            ...(thread === undefined ? {} : { thread }),
            ...(bot === undefined ? {} : { bot }),
            since: from,
            ...(until === undefined ? {} : { until: epochMs('until', until) })
          },
          READ_TIMEOUT_MS
        )
        return json({
          ...report,
          since: new Date(report.since).toISOString(),
          until: new Date(report.until).toISOString()
        })
      })
  )
}
