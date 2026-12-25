import type { BotToolServer } from '../../../shared/bot-tools'
import { sessionCallerEnv } from '../../runtime/agent-session/environment/structured-session-child-env'
import { cmdShimArgument } from '../../bots/bot-tools-claude'
import {
  getBotMcpWorkspaceKey,
  getBotPrimaryProjectPath
} from '../../bots/bot-project-session-context'

const SQUAD_SERVER_NAME = 'squad'

/** `orca mcp serve` as a bot's chat starts it; null when this app's CLI cannot be found. */
export function squadServerForBotChat(input: {
  sessionId: string
  home: string
  /** The folder of the project the bot is bound to. */
  projectPath?: string
}): Extract<BotToolServer, { command: string }> | null {
  const env = sessionCallerEnv(input.sessionId)
  const launcher = env.ORCA_CLI_COMMAND
  if (!launcher) {
    return null
  }
  const args = [
    'mcp',
    'serve',
    '--bot-home',
    input.home,
    ...(input.projectPath ? ['--project', input.projectPath] : [])
  ]
  // A dev build's launcher is a .cmd script, which the agents can only start through cmd.
  return /\.(cmd|bat)$/i.test(launcher)
    ? {
        name: SQUAD_SERVER_NAME,
        command: 'cmd',
        args: ['/c', launcher, ...args.map(cmdShimArgument)],
        env
      }
    : { name: SQUAD_SERVER_NAME, command: launcher, args, env }
}

/** What a bot's chat adds to its launch's servers. */
export function botChatLaunchInputs(
  bot: Parameters<typeof getBotMcpWorkspaceKey>[0],
  sessionId: string,
  home: string,
  store: Parameters<typeof getBotMcpWorkspaceKey>[1]
) {
  return {
    workspaceKey: getBotMcpWorkspaceKey(bot, store),
    squad: squadServerForBotChat({
      sessionId,
      home,
      projectPath: getBotPrimaryProjectPath(bot, store)
    })
  }
}
