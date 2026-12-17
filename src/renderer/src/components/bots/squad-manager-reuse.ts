import type { Bot } from '../../../../shared/bot-types'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'
import type { SquadProposalMember } from './squad-manager-contract'

/**
 * Mirrors the host's reuse rule: the bot must be a local bot with the same built-in template
 * (`bot.templateId === member.roleId`) or matching name/handle (case-insensitive).
 */
export function squadBotMatchesReuseRule(
  member: Pick<SquadProposalMember, 'roleId' | 'name' | 'handle'>,
  bot: Pick<Bot, 'hostId' | 'templateId' | 'name'>
): boolean {
  if (bot.hostId !== LOCAL_EXECUTION_HOST_ID) {
    return false
  }
  if (bot.templateId !== undefined && bot.templateId === member.roleId) {
    return true
  }
  const names = new Set(
    [member.name, member.handle]
      .map((value) => value.trim().toLowerCase())
      .filter((value) => value.length > 0)
  )
  return names.has(bot.name.trim().toLowerCase())
}
