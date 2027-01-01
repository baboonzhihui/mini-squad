// The tools that operate the Squad in use: its window, and its chats and groups without the window.
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import type { AiGroupAction } from '../../../shared/rpc-contract/ai-access-params'
import { GENERIC_FAILURE_REASON } from '../../../shared/agent-conversations/agent-failure-reason'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import { answer, json, registerInputTools } from './squad-window-input-tools'
import type { SquadCall, SquadWindows } from './squad-window-tools'

const REAL = { readOnlyHint: false, destructiveHint: true, openWorldHint: true }
const READ = { readOnlyHint: true, openWorldHint: false }

const group = lazyZodSchema(() => z.string().describe('A group, by name or id.'))
const thread = lazyZodSchema(() =>
  z
    .string()
    .optional()
    .describe('One of its older threads, kept to read. Without it, the group’s chat.')
)
const chat = lazyZodSchema(() =>
  z.string().optional().describe('A chat id from squad_team, squad_new_chat or squad_read.')
)

type Team = {
  bots: { id: string; name: string; agent: string; paused: boolean; chatSessionId?: string }[]
  groups: {
    id: string
    name: string
    members: { botId: string }[]
    threads?: { id: string; title?: string | null }[]
  }[]
  projects: { id: string; displayName: string }[]
}

async function readTeam(call: SquadCall): Promise<Team> {
  const [{ bots }, { groups }, { projects }] = await Promise.all([
    call<Pick<Team, 'bots'>>('bots.list'),
    call<Pick<Team, 'groups'>>('bots.groups.list'),
    call<Pick<Team, 'projects'>>('project.list')
  ])
  return { bots, groups, projects }
}

function describeTeam({ bots, groups, projects }: Team) {
  const names = new Map(bots.map((bot) => [bot.id, bot.name]))
  return {
    bots: bots.map(({ id, name, agent, paused, chatSessionId }) => ({
      id,
      name,
      agent,
      ...(paused ? { paused } : {}),
      chat: chatSessionId ?? null
    })),
    groups: groups.map(({ id, name, members, threads }) => ({
      id,
      name,
      bots: members.map((member) => names.get(member.botId) ?? member.botId),
      threads: (threads ?? []).map((entry) => ({ id: entry.id, title: entry.title ?? '' }))
    })),
    projects: projects.map(({ id, displayName }) => ({ id, name: displayName }))
  }
}

/** Exactly one of a chat and a group. */
function target(input: { chat?: string; group?: string; thread?: string }) {
  if (input.chat !== undefined && input.group === undefined) {
    return { chat: input.chat }
  }
  if (input.group !== undefined && input.chat === undefined) {
    const { group, thread } = input
    return { room: { group, ...(thread ? { thread } : {}) } }
  }
  throw new Error('Give either a chat or a group.')
}

/** Replace raw error text with the structured safe reason on chat reads; leave transcripts alone. */
function sanitizeChatReadResult(result: unknown): unknown {
  if (
    !result ||
    typeof result !== 'object' ||
    !('source' in result) ||
    result.source !== 'chat' ||
    !('entries' in result) ||
    !Array.isArray(result.entries)
  ) {
    return result
  }
  return {
    ...result,
    entries: result.entries.map((entry: unknown) => {
      if (entry && typeof entry === 'object' && 'kind' in entry && entry.kind === 'error') {
        const reason =
          'reason' in entry && typeof entry.reason === 'string'
            ? entry.reason
            : GENERIC_FAILURE_REASON
        return { ...entry, text: reason, reason }
      }
      return entry
    })
  }
}

export function registerSquadControlTools(server: McpServer, windows: SquadWindows): void {
  const getCall = (): Promise<SquadCall> => windows.control()
  registerInputTools(server, 'squad', 'the Squad its owner is using', getCall)
  const onGroup = async (action: AiGroupAction): Promise<unknown> =>
    (await getCall())('aiAccess.group', { action }, 60_000)

  server.registerTool(
    'squad_team',
    {
      description:
        'List the bots with their main chats, the groups with any older threads, and projects.',
      annotations: READ
    },
    () => answer(async () => json(describeTeam(await readTeam(await getCall()))))
  )
  server.registerTool(
    'squad_new_chat',
    {
      description:
        'Start a new chat with a bot. Answers with its id. Nothing runs until squad_send. A group has one chat: squad_send to the group.',
      inputSchema: { bot: z.string().describe('A bot, by name or id.') },
      annotations: REAL
    },
    (input) =>
      answer(async () => {
        const call = await getCall()
        const { bots } = await call<Pick<Team, 'bots'>>('bots.list')
        const wanted = input.bot.toLowerCase()
        const bot = bots.find(
          (entry) => entry.id === input.bot || entry.name.toLowerCase() === wanted
        )
        if (!bot) {
          throw new Error(
            `No bot is called "${input.bot}". There is: ${bots.map((entry) => entry.name).join(', ') || 'none'}`
          )
        }
        const { sessionId } = await call<{ sessionId: string }>('bots.session.start', {
          botId: bot.id
        })
        return json({ bot: bot.name, chat: sessionId })
      })
  )
  server.registerTool(
    'squad_new_group',
    {
      description:
        'Make a group from bots that already exist, for a project if one is given. Work groups need at least one that plans (技术经理, tech lead), one that builds and one that tests; pick them by what each is for in squad_team, even when an engine is not the one you want.',
      inputSchema: {
        name: z
          .string()
          .describe(
            'What the group will deliver, in a few words of its owner’s language, like “Order export” or “订单导出”. Not “test”, “dev group”, the project or the bots.'
          ),
        bots: z.array(z.string()).min(1).max(32).describe('Bots, by name or id.'),
        project: z.string().optional().describe('A project, by name or id.')
      },
      annotations: REAL
    },
    (input) => answer(async () => json(await onGroup({ kind: 'create', ...input })))
  )
  server.registerTool(
    'squad_send',
    {
      description:
        'Send a message as the owner, to a chat or a group. The bots really run it: it uses quota and can change files. Answers once it is taken; follow it with squad_read.',
      inputSchema: { chat, group: group.optional(), text: z.string().min(1) },
      annotations: REAL
    },
    ({ text, ...input }) =>
      answer(async () => {
        const to = target(input)
        return json(
          to.room
            ? await onGroup({ kind: 'send', ...to.room, text })
            : await (
                await getCall()
              )('agent.send', { id: to.chat, text })
        )
      })
  )
  server.registerTool(
    'squad_read',
    {
      description:
        "Read the newest messages of a chat or a group. A group's turns name each bot's own chat, whose steps this reads too. Failed turns and chat error entries include a safe reason and, for usage limits, resumesAt or resetsAt ISO timestamps.",
      inputSchema: {
        chat,
        group: group.optional(),
        thread,
        limit: z.number().int().min(1).max(100).optional()
      },
      annotations: READ
    },
    ({ limit, ...input }) =>
      answer(async () => {
        const to = target(input)
        const newest = limit === undefined ? {} : { limit }
        return json(
          to.room
            ? await onGroup({ kind: 'read', ...to.room, ...newest })
            : sanitizeChatReadResult(
                await (
                  await getCall()
                )('agent.read', { id: to.chat, ...newest })
              )
        )
      })
  )
  server.registerTool(
    'squad_stop',
    {
      description: 'Stop what a chat is doing, or every bot in a group, or one of them.',
      inputSchema: { chat, group: group.optional(), thread, bot: z.string().optional() },
      annotations: { ...REAL, openWorldHint: false }
    },
    ({ bot, ...input }) =>
      answer(async () => {
        const to = target(input)
        return json(
          to.room
            ? await onGroup({ kind: 'stop', ...to.room, ...(bot ? { bot } : {}) })
            : await (
                await getCall()
              )('aiAccess.stopChat', { id: to.chat })
        )
      })
  )
}
