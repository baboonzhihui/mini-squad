// The tools that operate the Squad in use: its window, and its chats and groups without the window.
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import type { AiGroupAction } from '../../../shared/rpc-contract/ai-access-params'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import { answer, json, registerInputTools } from './squad-window-input-tools'
import type { SquadCall, SquadWindows } from './squad-window-tools'

const REAL = { readOnlyHint: false, destructiveHint: true, openWorldHint: true }
const READ = { readOnlyHint: true, openWorldHint: false }

const group = lazyZodSchema(() => z.string().describe('A group, by name or id.'))
const thread = lazyZodSchema(() =>
  z.string().optional().describe('One of its threads. Without it, the group’s first conversation.')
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

export function registerSquadControlTools(server: McpServer, windows: SquadWindows): void {
  const getCall = (): Promise<SquadCall> => windows.control()
  registerInputTools(server, 'squad', 'the Squad its owner is using', getCall)
  const onGroup = async (action: AiGroupAction): Promise<unknown> =>
    (await getCall())('aiAccess.group', { action }, 60_000)

  server.registerTool(
    'squad_team',
    {
      description:
        'List the bots with their main chats, the groups with their threads, and projects.',
      annotations: READ
    },
    () => answer(async () => json(describeTeam(await readTeam(await getCall()))))
  )
  server.registerTool(
    'squad_new_chat',
    {
      description:
        'Start a new chat with a bot, or a new thread in a group. Answers with its id. Nothing runs until squad_send.',
      inputSchema: {
        bot: z.string().optional().describe('A bot, by name or id.'),
        group: group.optional()
      },
      annotations: REAL
    },
    (input) =>
      answer(async () => {
        if (input.group !== undefined && input.bot === undefined) {
          return json(await onGroup({ kind: 'thread', group: input.group }))
        }
        if (input.bot === undefined || input.group !== undefined) {
          throw new Error('Give either a bot or a group.')
        }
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
      description: 'Make a group of bots, for a project if one is given.',
      inputSchema: {
        name: z.string(),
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
      inputSchema: { chat, group: group.optional(), thread, text: z.string().min(1) },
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
        "Read the newest messages of a chat or a group. A group's turns name each bot's own chat, whose steps this reads too.",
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
            : await (
                await getCall()
              )('agent.read', { id: to.chat, ...newest })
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
