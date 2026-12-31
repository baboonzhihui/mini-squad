import type { Nodes } from 'mdast'
import { botGroupReplyMentions } from '../../shared/bots/bot-group-mentions'
import { splitSquadHandoff } from '../../shared/squad/handoff-protocol'

type MarkdownParser = { parse(value: string): Nodes }
let markdownLoader: Promise<MarkdownParser> | null = null

// GFM, as replies render: table cells end inline code at a pipe.
function loadMarkdownParser(): Promise<MarkdownParser> {
  markdownLoader ??= Promise.all([import('unified'), import('remark-parse'), import('remark-gfm')])
    .then(([{ unified }, { default: remarkParse }, { default: remarkGfm }]) =>
      unified().use(remarkParse).use(remarkGfm)
    )
    .catch((error: unknown) => {
      markdownLoader = null
      throw error
    })
  return markdownLoader
}

/** `reply` with its Markdown code (fenced, indented, inline) and block quotes blanked in place,
 *  lines and offsets kept; text with no `@` has nothing to blank. */
export async function blankMarkdownCode(reply: string): Promise<string> {
  return reply.includes('@') ? withoutMarkdownCode(reply) : reply
}

/** `blankMarkdownCode` for a reader of every word, not only of its mentions. */
export async function withoutMarkdownCode(reply: string): Promise<string> {
  const markdown = await loadMarkdownParser()
  const ranges: [number, number][] = []
  const pending: Nodes[] = [markdown.parse(reply)]
  for (let node = pending.pop(); node; node = pending.pop()) {
    const { start, end } = node.position ?? {}
    const masked = node.type === 'code' || node.type === 'inlineCode' || node.type === 'blockquote'
    if (masked && start?.offset !== undefined && end?.offset !== undefined) {
      ranges.push([start.offset, end.offset])
    } else if ('children' in node) {
      for (const child of node.children) {
        pending.push(child)
      }
    }
  }
  // Masked nodes never nest (their children are not walked), so one pass in source order builds it.
  const parts: string[] = []
  let cursor = 0
  for (const [start, end] of ranges.toSorted((left, right) => left[0] - right[0])) {
    // One space per UTF-16 unit, so masked offsets index the original reply.
    const blank = reply
      .slice(start, end)
      .split('\n')
      .map((line) => ' '.repeat(line.length))
      .join('\n')
    parts.push(reply.slice(cursor, start), blank)
    cursor = end
  }
  parts.push(reply.slice(cursor))
  return parts.join('')
}

/** Who a reply wakes. Beside a hand-off block, only who its own words address: the block says what
 *  comes later too, such as "then give it to @Tester". */
export async function botGroupHandoffTargets(
  reply: string,
  ...[room, bots, speakerId]: DropFirst<Parameters<typeof botGroupReplyMentions>>
): Promise<ReturnType<typeof botGroupReplyMentions>> {
  const named = botGroupReplyMentions(await blankMarkdownCode(reply), room, bots, speakerId)
  const words = named.length > 1 ? splitSquadHandoff(reply)?.rest : undefined
  if (!words) {
    return named
  }
  const addressed = new Set(
    botGroupReplyMentions(await blankMarkdownCode(words), room, bots, speakerId).map(({ id }) => id)
  )
  return addressed.size > 0 ? named.filter(({ id }) => addressed.has(id)) : named
}

type DropFirst<T extends readonly unknown[]> = T extends [unknown, ...infer Rest] ? Rest : never
