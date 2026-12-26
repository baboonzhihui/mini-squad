// Input to a window over MCP, the same for the Squad in use and a test window.
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { CallToolResult } from '@modelcontextprotocol/sdk/types.js'
import { z } from 'zod'
import type { AppWindowActionResult } from '../../../shared/ai-access/ai-access-contract'
import { lazyZodSchema } from '../../../shared/schema/lazy-zod-schema'
import type { SquadCall } from './squad-window-tools'

const ref = lazyZodSchema(() =>
  z.string().describe('A ref from the latest snapshot, such as @e12.')
)

export const json = (value: unknown): CallToolResult => ({
  content: [{ type: 'text', text: JSON.stringify(value, null, 1) }]
})

export async function answer(run: () => Promise<CallToolResult>): Promise<CallToolResult> {
  try {
    return await run()
  } catch (error) {
    const text = error instanceof Error ? error.message : String(error)
    return { isError: true, content: [{ type: 'text', text }] }
  }
}

export function actOn(
  getCall: () => Promise<SquadCall>,
  action: Record<string, unknown>
): Promise<CallToolResult> {
  return answer(async () =>
    json(await (await getCall())<AppWindowActionResult>('aiAccess.act', { action }))
  )
}

/** Clicks, typing and keys for one window, named after `prefix`. */
export function registerInputTools(
  server: McpServer,
  prefix: 'squad' | 'test',
  which: string,
  getCall: () => Promise<SquadCall>
): void {
  const annotations = {
    readOnlyHint: false,
    destructiveHint: prefix === 'squad',
    openWorldHint: false
  }
  const act = (action: Record<string, unknown>): Promise<CallToolResult> => actOn(getCall, action)
  const after = 'Answers with where the window is then, where it went, and new errors.'

  server.registerTool(
    `${prefix}_click`,
    {
      description: `Click a control in ${which}. ${after}`,
      inputSchema: {
        ref,
        button: z.enum(['left', 'right']).optional(),
        clicks: z.number().int().min(1).max(3).optional()
      },
      annotations
    },
    (input) => act({ kind: 'click', ...input })
  )
  server.registerTool(
    `${prefix}_type`,
    {
      description: `Type into a control in ${which}, or where its focus is. ${after}`,
      inputSchema: {
        ref: ref.optional(),
        text: z.string(),
        replace: z.boolean().optional().describe('Replace what the field holds.'),
        submit: z.boolean().optional().describe('Press Enter afterwards.')
      },
      annotations
    },
    (input) => act({ kind: 'type', ...input })
  )
  server.registerTool(
    `${prefix}_key`,
    {
      description: `Press a key in ${which}, such as Escape or Control+K. ${after}`,
      inputSchema: { keys: z.string() },
      annotations
    },
    (input) => act({ kind: 'key', ...input })
  )
  server.registerTool(
    `${prefix}_scroll`,
    {
      description: `Scroll ${which} over a control, or its middle, by pixels.`,
      inputSchema: { ref: ref.optional(), x: z.number().optional(), y: z.number().optional() },
      annotations
    },
    (input) => act({ kind: 'scroll', ...input })
  )
}

export function registerWaitTool(
  server: McpServer,
  prefix: 'squad' | 'test',
  which: string,
  getCall: () => Promise<SquadCall>
): void {
  server.registerTool(
    `${prefix}_wait`,
    {
      description: `Wait until ${which} shows some text, or no longer does.`,
      inputSchema: {
        text: z.string(),
        gone: z.boolean().optional(),
        timeout_ms: z.number().int().min(0).max(60_000).optional()
      },
      annotations: { readOnlyHint: true, openWorldHint: false }
    },
    ({ text, gone, timeout_ms = 10_000 }) =>
      answer(async () =>
        json(
          await (
            await getCall()
          )('aiAccess.waitForText', { text, gone, timeoutMs: timeout_ms }, timeout_ms + 10_000)
        )
      )
  )
}
