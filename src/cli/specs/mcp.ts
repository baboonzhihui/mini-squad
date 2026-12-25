import { CLI_GLOBAL_FLAGS } from '../../shared/cli/cli-argument-boundary'
import type { CommandSpec } from '../discovery/command-spec'
import { LOCAL_COMMAND_FLAGS } from '../arguments/args'

export const MCP_COMMAND_SPECS: CommandSpec[] = [
  {
    path: ['mcp', 'list'],
    summary: 'List the MCP servers configured in Orca on the selected host',
    usage: 'orca mcp list [--json]',
    allowedFlags: [...CLI_GLOBAL_FLAGS],
    notes: [
      'JSON includes server IDs, names, transport, source plugin keys, agent exclusions and counts of explicit workspace assignments.'
    ],
    examples: ['orca mcp list --json']
  },
  {
    path: ['mcp', 'serve'],
    summary: 'Run the MCP server that lets an AI look at Orca and test it in a hidden window',
    usage: 'orca mcp serve [--bot-home <folder>] [--project <folder>]',
    allowedFlags: [...LOCAL_COMMAND_FLAGS, 'bot-home', 'project'],
    notes: [
      'An AI app starts it from its MCP configuration; Settings › General › AI access copies one.',
      'The Orca in use can only be looked at. Clicks and typing go to a separate hidden window with made-up data.',
      "--bot-home is Orca's own, for a bot's chat: it adds the bot's messages, to-dos and notes."
    ],
    examples: ['claude mcp add squad -- orca mcp serve']
  },
  {
    path: ['mcp', 'connect'],
    summary: "Run one of this host's MCP servers over stdio for an agent's own MCP config",
    usage: 'orca mcp connect <id> --agent <agent> [--workspace <id> | --outside-workspace]',
    allowedFlags: [...LOCAL_COMMAND_FLAGS, 'id', 'agent', 'workspace', 'outside-workspace'],
    booleanFlags: ['outside-workspace'],
    positionalArgs: ['id'],
    // Orca writes it into Grok's, Cursor's and Droid's MCP files; nobody types it.
    hidden: true
  },
  {
    path: ['mcp', 'exec'],
    summary: "Start one of this host's command MCP servers with its saved environment",
    usage: 'orca mcp exec <id> --agent <agent> [--workspace <id> | --outside-workspace]',
    allowedFlags: [...LOCAL_COMMAND_FLAGS, 'id', 'agent', 'workspace', 'outside-workspace'],
    booleanFlags: ['outside-workspace'],
    positionalArgs: ['id'],
    // Orca writes it into an agent terminal's MCP config for a server with saved env; nobody types it.
    hidden: true
  },
  {
    path: ['mcp', 'env'],
    summary: "Print a command MCP server's saved environment for a WSL terminal's wrapper",
    usage: 'orca mcp env <id> --agent <agent> [--workspace <id> | --outside-workspace]',
    allowedFlags: [...LOCAL_COMMAND_FLAGS, 'id', 'agent', 'workspace', 'outside-workspace'],
    booleanFlags: ['outside-workspace'],
    positionalArgs: ['id'],
    // Orca's WSL wrapper reads its NUL-separated output from a pipe; nobody types it.
    hidden: true
  }
]
