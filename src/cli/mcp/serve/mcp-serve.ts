import { serveSquadMcp } from '../../../main/mcp-servers/squad-server/squad-server'
import { readOrcaCliVersion } from '../../cli-version'
import type { CommandHandler } from '../../dispatch/dispatch'
import { SquadMcpWindows } from './squad-mcp-windows'

export const MCP_SERVE_HANDLERS: Record<string, CommandHandler> = {
  'mcp serve': ({ cwd }) => serveSquadMcp(readOrcaCliVersion() ?? '0.0.0', new SquadMcpWindows(cwd))
}
