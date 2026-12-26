// Adds Squad to the MCP servers of the owner's own Claude Code, only when they press Connect.
// Claude's own command writes its config, so a running Claude never loses what it saved.
import { readFile } from 'node:fs/promises'
import { homedir } from 'node:os'
import { runProcess } from '@orca/process-host'
import {
  SQUAD_MCP_SERVER_NAME,
  type ClaudeCodeConnection,
  type SquadMcpServer
} from '../../shared/ai-access/claude-code-connection'
import { resolveCliCommandAsync } from '../../shared/shell/command-resolution/node-cli-command-async-resolution'
import { withoutByteOrderMark } from '../../shared/text/byte-order-mark'
import { claudeAccountConfigFile } from '../bots/bot-tools-claude'

const CLAUDE_TIMEOUT_MS = 30_000

function entry(value: unknown, key: string): unknown {
  return typeof value === 'object' && value !== null
    ? Object.getOwnPropertyDescriptor(value, key)?.value
    : undefined
}

/** What Claude's config file says of the server named `squad`. */
export function claudeCodeConnectionIn(
  config: string | null,
  server: SquadMcpServer
): Exclude<ClaudeCodeConnection, 'not-installed'> {
  let saved: unknown
  try {
    saved = entry(
      entry(JSON.parse(withoutByteOrderMark(config ?? '{}')), 'mcpServers'),
      SQUAD_MCP_SERVER_NAME
    )
  } catch {
    return 'disconnected'
  }
  if (saved === undefined) {
    return 'disconnected'
  }
  return entry(saved, 'command') === server.command &&
    JSON.stringify(entry(saved, 'args')) === JSON.stringify(server.args)
    ? 'connected'
    : 'other'
}

async function readSaved(server: SquadMcpServer) {
  const file = await claudeAccountConfigFile(process.env.CLAUDE_CONFIG_DIR?.trim() || null)
  return claudeCodeConnectionIn(await readFile(file, 'utf8').catch(() => null), server)
}

export async function readClaudeCodeConnection(
  server: SquadMcpServer
): Promise<ClaudeCodeConnection> {
  const claude = await resolveCliCommandAsync('claude')
  return claude === 'claude' ? 'not-installed' : readSaved(server)
}

export async function setClaudeCodeConnection(
  server: SquadMcpServer,
  connect: boolean
): Promise<ClaudeCodeConnection> {
  const claude = await resolveCliCommandAsync('claude')
  if (claude === 'claude') {
    return 'not-installed'
  }
  const said: string[] = []
  const run = async (...args: string[]) => {
    const { stderr, stdout } = await runProcess({
      program: claude,
      args: ['mcp', ...args],
      cwd: homedir(),
      env: process.env,
      timeoutMs: CLAUDE_TIMEOUT_MS
    })
    said.push(stderr.trim() || stdout.trim())
  }
  const before = await readSaved(server)
  if (before === (connect ? 'connected' : 'disconnected')) {
    return before
  }
  if (before !== 'disconnected') {
    await run('remove', '--scope', 'user', SQUAD_MCP_SERVER_NAME)
  }
  if (connect) {
    await run(
      'add-json',
      '--scope',
      'user',
      SQUAD_MCP_SERVER_NAME,
      JSON.stringify({ type: 'stdio', ...server })
    )
  }
  const after = await readSaved(server)
  if (after !== (connect ? 'connected' : 'disconnected')) {
    throw new Error(said.at(-1) || 'Claude Code did not save it.')
  }
  return after
}
