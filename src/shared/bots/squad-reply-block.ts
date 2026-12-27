// The fenced JSON blocks a Squad manager reply carries for its confirmation cards.
import type * as z from 'zod'

export type SquadBlockResult<T> =
  | { status: 'none' }
  | { status: 'invalid'; error: string }
  | { status: 'ok'; value: T }

const CLOSE_FENCE = /^\s*```\s*$/

/** A smaller model often writes a block as plain `json`; its fields say which it is. */
const BLOCK_FIELDS: readonly [RegExp, string][] = [
  [/"proposalId"\s*:/, 'squad-proposal'],
  [/"actionId"\s*:/, 'squad-bot'],
  [/^\s*\{\s*"(remember|forget)"\s*:/, 'squad-memory'],
  [/^\s*\{\s*"decision"\s*:/, 'squad-arbitration']
]

type Block = { fence: string; json: string; closed: boolean }

function scan(text: string, fences: readonly string[]): { blocks: Block[]; display: string } {
  const open = new RegExp(`^\\s*\`\`\`(${[...fences, 'json'].join('|')})\\s*$`, 'i')
  const kept: string[] = []
  const blocks: Block[] = []
  let current: { fence: string; lines: string[] } | null = null
  const end = (block: { fence: string; lines: string[] }, closed: boolean): void => {
    const [opening, ...body] = block.lines
    const json = body.join('\n')
    const fence =
      block.fence === 'json' ? BLOCK_FIELDS.find(([id]) => id.test(json))?.[1] : block.fence
    if (fence && fences.includes(fence)) {
      blocks.push({ fence, json, closed })
    } else {
      kept.push(opening, ...body, ...(closed ? ['```'] : []))
    }
  }
  for (const line of text.replace(/\r\n?/g, '\n').split('\n')) {
    const fence = current === null ? open.exec(line)?.[1] : undefined
    if (fence) {
      current = { fence: fence.toLowerCase(), lines: [line] }
    } else if (current === null) {
      kept.push(line)
    } else if (CLOSE_FENCE.test(line)) {
      end(current, true)
      current = null
    } else {
      current.lines.push(line)
    }
  }
  if (current) {
    end(current, false)
  }
  const display = kept
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
  return { blocks, display }
}

/** The reply without its blocks, one still streaming included. */
export function stripSquadBlocks(text: string, fences: readonly string[]): string {
  return scan(text, fences).display
}

export function formatZodError(error: z.ZodError): string {
  return error.issues
    .slice(0, 8)
    .map((issue) => `${issue.path.length > 0 ? `${issue.path.join('.')}: ` : ''}${issue.message}`)
    .join('; ')
}

/** Reads at most one `fence` block. `retired` names a block an earlier release wrote: it reads as none. */
export function readSquadBlock<T>(
  text: string,
  fence: string,
  schema: { safeParse: (value: unknown) => z.ZodSafeParseResult<T> },
  retired: (value: unknown) => boolean = () => false
): SquadBlockResult<T> {
  const blocks = scan(text, [fence]).blocks
  const block = blocks[0]
  if (!block) {
    return { status: 'none' }
  }
  if (blocks.length > 1) {
    return { status: 'invalid', error: `回复中只能包含一个 ${fence} 块` }
  }
  if (!block.closed) {
    return { status: 'invalid', error: `${fence} 块没有写完整` }
  }
  let value: unknown
  try {
    value = JSON.parse(block.json)
  } catch (error) {
    return {
      status: 'invalid',
      error: `JSON 无法解析：${error instanceof Error ? error.message : String(error)}`
    }
  }
  if (retired(value)) {
    return { status: 'none' }
  }
  const parsed = schema.safeParse(value)
  return parsed.success
    ? { status: 'ok', value: parsed.data }
    : { status: 'invalid', error: formatZodError(parsed.error) }
}
