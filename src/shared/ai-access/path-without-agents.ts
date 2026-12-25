import { existsSync } from 'node:fs'
import { delimiter, join } from 'node:path'

/** The folder of a test instance's scripted agent. While set, chats can run no other. */
export const AI_TEST_AGENTS_DIR_ENV = 'ORCA_AI_TEST_AGENTS_DIR'

const AGENT_COMMANDS = [
  'claude',
  'codex',
  'opencode',
  'opencode2',
  'agy',
  'cursor-agent',
  'gemini',
  'grok'
]
const COMMAND_EXTENSIONS = process.platform === 'win32' ? ['.exe', '.cmd'] : ['']

/** PATH with `agentsDir` in place of every folder that holds an agent CLI. */
export function pathWithOnlyAgentsIn(agentsDir: string, path: string): string {
  const others = path
    .split(delimiter)
    .filter(
      (directory) =>
        !AGENT_COMMANDS.some((command) =>
          COMMAND_EXTENSIONS.some((extension) => existsSync(join(directory, command + extension)))
        )
    )
  return [agentsDir, ...others].join(delimiter)
}
