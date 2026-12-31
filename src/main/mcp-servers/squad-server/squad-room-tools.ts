// How a group's members change their project's code: in the group's own copy, merged once the owner agrees.
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import type { SquadTeam } from './squad-team-tools'

export function registerSquadRoomTools(server: McpServer, team: SquadTeam): void {
  const command = (verb: 'start' | 'merge') => async () => {
    const { ok, text } = await team.run(['squad', 'room', verb])
    return { isError: !ok, content: [{ type: 'text' as const, text }] }
  }
  server.registerTool(
    'start_changes',
    {
      description:
        "In a group with a project: get the folder to change its code in, before your first change there. Makes the group's own copy the first time, and later says whether its dependencies are installed. Not needed for questions, reading or discussion."
    },
    command('start')
  )
  server.registerTool(
    'merge_changes',
    {
      description:
        "Merge your group's finished, checked and committed work into the project's branch. The first call asks your owner; call it again once they agreed. Never merge the group's branch any other way."
    },
    command('merge')
  )
}
