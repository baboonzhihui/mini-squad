import type { CliInstallStatus } from '../cli/cli-install-types'

export const SQUAD_MCP_SERVER_NAME = 'squad'

/** Whether Claude Code on this computer has Squad among its MCP servers. `other`: a server of that
 *  name that starts something else, such as an earlier Squad. */
export type ClaudeCodeConnection = 'connected' | 'other' | 'disconnected' | 'not-installed'

export type SquadMcpServer = { command: string; args: string[]; env: Record<string, string> }

/** How any AI app starts this Squad's MCP server. */
export function squadMcpServer(
  cli: Pick<CliInstallStatus, 'launcherPath' | 'commandName'>
): SquadMcpServer {
  return {
    command: cli.launcherPath ?? cli.commandName,
    args: ['mcp', 'serve'],
    // An AI running in Orca hands its tools Orca's own data folder.
    env: { ORCA_USER_DATA_PATH: '' }
  }
}
