// What a bot's chat does with its team, several at a time and without a shell. Each operation is the
// `orca` command of the same job, so its checks and permissions are the command's own.
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { z } from 'zod'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'

export type SquadTeam = {
  /** Runs one command in this process; `ok` is false when it failed. */
  run(argv: string[]): Promise<{ ok: boolean; text: string }>
  readMemory(words: string[]): Promise<string>
  addMemory(lines: string[]): Promise<void>
}

type FlagValue = string | string[] | undefined

const MAX_BATCH = 20

function command(path: string[], flags: Record<string, FlagValue>, switches: string[] = []) {
  return [
    ...path,
    ...Object.entries(flags).flatMap(([name, value]) =>
      value === undefined ? [] : [value].flat().map((one) => `--${name}=${one}`)
    ),
    ...switches.map((name) => `--${name}`)
  ]
}

/** Runs each in order; one that fails is reported and the rest still run. */
async function runAll(team: SquadTeam, commands: string[][]): Promise<CallToolResult> {
  const results: Awaited<ReturnType<SquadTeam['run']>>[] = []
  for (const argv of commands) {
    results.push(await team.run(argv))
  }
  const text = results
    .map(({ ok, text }, index) =>
      results.length === 1 ? text : `${index + 1}. ${ok ? '' : 'FAILED: '}${text}`
    )
    .join('\n\n')
  return { isError: results.every(({ ok }) => !ok), content: [{ type: 'text', text }] }
}

const files = lazyZodSchema(() =>
  z.array(z.string()).optional().describe('Paths of files to attach.')
)
const todoId = lazyZodSchema(() => z.string().describe('The to-do number, such as 12.'))
const status = lazyZodSchema(() => z.enum(['planned', 'in-progress', 'waiting']).optional())

const TodoChange = lazyZodSchema(() =>
  z.discriminatedUnion('action', [
    z.object({
      action: z.literal('add'),
      title: z.string(),
      description: z.string().optional(),
      done_means: z.string().optional().describe('What must be true for it to be done.'),
      for: z.string().optional().describe('The bot it belongs to. Yours when absent.'),
      wake: z
        .boolean()
        .optional()
        .describe(
          'With `for` a member of your group: false only lists it, for laying out a plan, and the member starts when you @ it.'
        ),
      status,
      links: z.array(z.string()).optional()
    }),
    z.object({
      action: z.literal('edit'),
      id: todoId,
      title: z.string().optional(),
      description: z.string().optional(),
      done_means: z.string().optional(),
      status,
      note: z.string().optional(),
      comment: z.string().optional()
    }),
    z.object({ action: z.literal('comment'), id: todoId, text: z.string(), files }),
    z.object({ action: z.literal('done'), id: todoId, note: z.string().optional() }),
    z.object({ action: z.literal('cancel'), id: todoId, reason: z.string() }),
    z.object({
      action: z.literal('reassign'),
      id: todoId,
      to: z.string().describe('A bot name.'),
      note: z.string().optional()
    })
  ])
)

const bot = (name: string): string => (name.startsWith('bot:') ? name : `bot:${name}`)

function todoCommand(change: z.infer<typeof TodoChange>): string[] {
  switch (change.action) {
    case 'add':
      return command(
        ['bot', 'item', 'add'],
        {
          title: change.title,
          description: change.description,
          'done-means': change.done_means,
          for: change.for && bot(change.for),
          status: change.status,
          link: change.links
        },
        change.for && change.wake === false ? ['no-wake'] : []
      )
    case 'edit':
      return command(['bot', 'item', 'set'], {
        id: change.id,
        title: change.title,
        description: change.description,
        'done-means': change.done_means,
        status: change.status,
        note: change.note,
        comment: change.comment
      })
    case 'comment':
      return command(['bot', 'item', 'comment'], {
        id: change.id,
        text: change.text,
        file: change.files
      })
    case 'done':
      return command(['bot', 'item', 'done'], { id: change.id, note: change.note })
    case 'cancel':
      return command(['bot', 'item', 'cancel'], { id: change.id, reason: change.reason })
    case 'reassign':
      return command(['bot', 'item', 'reassign'], {
        id: change.id,
        to: bot(change.to),
        note: change.note
      })
  }
}

export function registerSquadTeamTools(server: McpServer, team: SquadTeam): void {
  server.registerTool(
    'team',
    {
      description:
        'List the bots on this computer: names, what each is for, and how to reach them.',
      annotations: { readOnlyHint: true, openWorldHint: false }
    },
    () => runAll(team, [['bot', 'list']])
  )
  server.registerTool(
    'send',
    {
      description:
        'Message other bots, one or several at once. A question comes back to you as mail; a handoff gives the work over. Either wakes that bot.',
      inputSchema: {
        messages: z
          .array(
            z.object({
              to: z.string().describe('A bot name.'),
              type: z.enum(['question', 'handoff', 'status']),
              subject: z.string(),
              body: z.string().optional(),
              todo: z.string().optional().describe('The to-do it is about.'),
              files
            })
          )
          .min(1)
          .max(MAX_BATCH)
      }
    },
    ({ messages }) =>
      runAll(
        team,
        messages.map((message) =>
          command(['orchestration', 'send'], {
            to: bot(message.to),
            type: message.type,
            subject: message.subject,
            body: message.body,
            item: message.todo,
            file: message.files
          })
        )
      )
  )
  server.registerTool(
    'reply',
    {
      description: 'Answer a message another bot sent you, by its message id.',
      inputSchema: { message_id: z.string(), body: z.string() }
    },
    ({ message_id, body }) =>
      runAll(team, [command(['orchestration', 'reply'], { id: message_id, body })])
  )
  server.registerTool(
    'todos',
    {
      description:
        'List to-dos, or show the given ones in full with their comments. Lists your open ones unless told otherwise.',
      inputSchema: {
        ids: z.array(z.string()).max(MAX_BATCH).optional(),
        bot: z.string().optional().describe('Whose to list.'),
        everyone: z.boolean().optional().describe("List every bot's."),
        this_chat: z.boolean().optional().describe('Only those of this chat or group.'),
        closed: z.boolean().optional().describe('Include finished and canceled ones.')
      },
      annotations: { readOnlyHint: true, openWorldHint: false }
    },
    (input) =>
      runAll(
        team,
        input.ids?.length
          ? input.ids.map((id) => command(['bot', 'item', 'show'], { id }))
          : [
              command(['bot', 'item', 'list'], { bot: input.bot }, [
                ...(input.everyone ? ['everyone'] : []),
                ...(input.this_chat ? ['here'] : []),
                ...(input.closed ? ['all'] : [])
              ])
            ]
      )
  )
  server.registerTool(
    'update_todos',
    {
      description:
        'Add, edit, comment on, finish, cancel or reassign to-dos, several in one call. Adding one for another bot, or reassigning it, wakes that bot; an add with `wake` false does not. In a group, members may reassign another member’s open to-do (unless assigned to the owner) to a current group member, and a tech lead may edit, comment on, close or reassign any to-do in that group.',
      inputSchema: { changes: z.array(TodoChange).min(1).max(MAX_BATCH) }
    },
    ({ changes }) => runAll(team, changes.map(todoCommand))
  )
  server.registerTool(
    'memory',
    {
      description:
        'Search your own notes (MEMORY.md and memory/), add dated lines to MEMORY.md, or take lines out of it. To replace a line, forget it and add the new one in the same call.',
      inputSchema: {
        search: z
          .array(z.string())
          .optional()
          .describe('Words to look for; a line with any of them matches.'),
        forget: z.array(z.string()).max(MAX_BATCH).optional().describe('The words of each fact.'),
        add: z.array(z.string()).max(MAX_BATCH).optional().describe('One fact a line.')
      }
    },
    async ({ search, forget, add }) => {
      const done = forget?.length
        ? await runAll(
            team,
            forget.map((fact) => command(['bot', 'memory', 'forget'], { fact }))
          )
        : { content: [] }
      if (add?.length) {
        await team.addMemory(add)
        done.content.push({ type: 'text', text: `Added ${add.length} to MEMORY.md.` })
      }
      if (search?.length || !done.content.length) {
        done.content.push({ type: 'text', text: await team.readMemory(search ?? []) })
      }
      return done
    }
  )
}
