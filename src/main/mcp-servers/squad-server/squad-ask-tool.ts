// A bot's question to its owner, as the card above the room's message box: on a to-do that waits for
// the answer, so it stays until it is answered and the answer comes back to the bot that asked.
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
import { BOT_ITEM_ASK_LIMITS as LIMITS } from '../../../shared/bots/bot-item-ask'
import {
  GROUP_MERGE_ASK_REFUSAL,
  looksLikeGroupMergeQuestion
} from '../../../shared/bots/bot-group-merge-ask-guard'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import type { SquadTeam } from './squad-team-tools'

const TITLE_MAX = 80

const Question = lazyZodSchema(() =>
  z.object({
    question: z
      .string()
      .trim()
      .min(1)
      .max(LIMITS.prompt)
      .describe(
        'One line ending in a question mark, about what changes for your owner: no file names, commands or code words.'
      ),
    options: z
      .array(
        z.object({
          label: z.string().trim().min(1).max(LIMITS.label),
          description: z
            .string()
            .trim()
            .max(LIMITS.detail)
            .optional()
            .describe('What happens for them when they pick it, just as plainly.')
        })
      )
      .min(2)
      .max(LIMITS.options)
      .optional()
      .describe('The answers to pick from. They can always write their own.'),
    recommended: z.number().int().min(1).optional().describe('Which option you advise, from 1.'),
    several: z.boolean().optional().describe('They may pick more than one.')
  })
)

const MadeItem = lazyZodSchema(() =>
  z.object({ result: z.object({ item: z.object({ number: z.number() }) }) })
)

const WaitingItems = lazyZodSchema(() =>
  z.object({
    result: z.object({
      items: z.array(
        z.object({
          number: z.number(),
          question: z
            .object({ decisions: z.array(z.object({ question: z.string() })).nullish() })
            .nullish()
        })
      )
    })
  })
)

function madeNumber(text: string): string | null {
  try {
    return String(MadeItem.parse(JSON.parse(text)).result.item.number)
  } catch {
    return null
  }
}

/** The to-do of this chat already waiting on the same question: a model that missed the first
 *  result asks again, and its owner would see the card twice. */
function waitingNumber(text: string, question: string): string | null {
  try {
    const { items } = WaitingItems.parse(JSON.parse(text)).result
    const same = items.find((item) => item.question?.decisions?.[0]?.question === question)
    return same ? String(same.number) : null
  } catch {
    return null
  }
}

/** In the order the command reads them: an option belongs to the question before it. */
function questionFlags(questions: readonly z.infer<typeof Question>[]): string[] {
  return questions.flatMap(({ question, options, recommended, several }) => [
    `--ask=${question}`,
    ...(options ?? []).map(({ label, description }) => {
      // The command reads what follows a bar as the detail.
      const name = label.replaceAll('|', '/')
      return `--option=${description ? `${name} | ${description}` : name}`
    }),
    ...(recommended ? [`--recommended=${recommended}`] : []),
    ...(several ? ['--multi'] : [])
  ])
}

export function registerSquadAskTool(server: McpServer, team: SquadTeam): void {
  server.registerTool(
    'ask_owner',
    {
      description:
        "Ask your owner to decide something. It shows above their message box with your options as buttons and stays there until they answer; the answer wakes you. The only way to ask them: a question in your message is easily missed. When the answer comes, act on it and finish the to-do it is on. Ask again on the same to-do to replace a question they haven't answered. To ask whether to merge a group's own code copy, call `merge_changes` directly instead.",
      inputSchema: {
        questions: z.array(Question).min(1).max(LIMITS.questions),
        why: z
          .string()
          .optional()
          .describe(
            'What they need to know to decide, in a line or two. Leave out what they know.'
          ),
        todo: z
          .string()
          .optional()
          .describe('Your open to-do it is about. Without one, it gets a to-do of its own.')
      }
    },
    async ({ questions, why, todo }) => {
      const ask = (id: string) =>
        team.run([
          'bot',
          'item',
          'set',
          `--id=${id}`,
          '--status=needs-you',
          ...(why?.trim() ? [`--comment=${why}`] : []),
          ...questionFlags(questions)
        ])
      const checkMergeAsk = async (): Promise<ReturnType<SquadTeam['run']> | null> => {
        if (
          !looksLikeGroupMergeQuestion(
            questions.map(({ question, options }) => ({ prompt: question, options }))
          )
        ) {
          return null
        }
        const checked = await team.run([
          'bot',
          'item',
          'set',
          '--id=_',
          '--status=needs-you',
          '--check',
          ...questionFlags(questions)
        ])
        return checked.ok ? null : checked
      }
      const askOnItsOwn = async (): ReturnType<SquadTeam['run']> => {
        const refused = await checkMergeAsk()
        if (refused) {
          return refused
        }
        const waiting = await team.run([
          'bot',
          'item',
          'list',
          '--here',
          '--status=needs-you',
          '--json'
        ])
        const again = waitingNumber(waiting.text, questions[0]!.question)
        if (again !== null) {
          return ask(again)
        }
        const title = `--title=${questions[0]!.question.slice(0, TITLE_MAX)}`
        const made = await team.run(['bot', 'item', 'add', title, '--json'])
        const id = made.ok ? madeNumber(made.text) : null
        if (id === null) {
          return { ok: false, text: made.text }
        }
        const result = await ask(id)
        if (!result.ok) {
          const reason = '--reason=The question was refused.'
          await team.run(['bot', 'item', 'cancel', `--id=${id}`, reason])
        }
        return result
      }
      const onTodo = todo ? await ask(todo) : null
      if (onTodo && !onTodo.ok && onTodo.text.includes(GROUP_MERGE_ASK_REFUSAL)) {
        return { isError: true, content: [{ type: 'text', text: onTodo.text }] }
      }
      // One already closed, or another member's, takes no question.
      const asked = onTodo?.ok ? onTodo : await askOnItsOwn()
      const text = asked.ok
        ? `${asked.text}\n\nYour owner sees it now. Don't repeat it in your message.`
        : asked.text
      return { isError: !asked.ok, content: [{ type: 'text', text }] }
    }
  )
}
