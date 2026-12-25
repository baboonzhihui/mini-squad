import { serveSquadMcp } from '../../../main/mcp-servers/squad-server/squad-server'
import { readInjectedBotToken } from '../../../shared/agent-session/lifecycle/launch/agent-session-caller-env'
import { readOrcaCliVersion } from '../../cli-version'
import { getOptionalStringFlag } from '../../arguments/flags'
import type { CommandHandler } from '../../dispatch/dispatch'
import { SquadMcpTeam } from './squad-mcp-team'
import { SquadMcpWindows } from './squad-mcp-windows'
import { findSourceProject } from './test-window-app'

export const MCP_SERVE_HANDLERS: Record<string, CommandHandler> = {
  'mcp serve': ({ cwd, flags }) => {
    const botHome = getOptionalStringFlag(flags, 'bot-home')
    const project = getOptionalStringFlag(flags, 'project') ?? cwd
    // A bot tests Squad only when Squad's source is its project; other bots never need the tools.
    const windows =
      botHome === undefined || findSourceProject(project)
        ? new SquadMcpWindows(
            project,
            botHome !== undefined || readInjectedBotToken() !== undefined
          )
        : null
    return serveSquadMcp(
      readOrcaCliVersion() ?? '0.0.0',
      windows,
      botHome === undefined ? null : new SquadMcpTeam(botHome)
    )
  }
}
