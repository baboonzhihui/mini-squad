// How a group's members change their project's code: in the group's own copy, merged once the owner agrees.
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { z } from 'zod'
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
        "Merge your group's finished, checked and committed work into the project's branch. The first call asks your owner; call it again once they agreed. Never merge the group's branch any other way. When assigned the complete check, record the result with check_head and check_result.",
      inputSchema: {
        check_head: z
          .string()
          .regex(/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/)
          .optional(),
        check_result: z.enum(['passed', 'failed', 'skipped']).optional()
      }
    },
    async ({ check_head, check_result }) => {
      const args = ['squad', 'room', 'merge']
      if (check_head !== undefined) {
        args.push('--check-head', check_head)
      }
      if (check_result !== undefined) {
        args.push('--check-result', check_result)
      }
      const { ok, text } = await team.run(args)
      return { isError: !ok, content: [{ type: 'text' as const, text }] }
    }
  )
}
