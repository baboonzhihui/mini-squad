// Who a group member can reach from its room, told with each turn so it never has to look.
import { join } from 'node:path'
import type { BotGroup, BotGroupMember } from '../../shared/bots/bot-group'
import { botMentionNames } from '../../shared/bots/bot-mention-names'
import { soulSpecialty } from '../../shared/bot-roster'
import { botHomeFolder, localBotHomeFilesystem } from './bot-home'
import type { BotGroupRuntime } from './bot-group-runtime'

export type BotGroupRosterMember = {
  /** What `@` can call it: its name first. */
  names: readonly string[]
  purpose: string | null
  paused: boolean
}

function groupBots(groups: BotGroupRuntime, group: Pick<BotGroup, 'members'>) {
  const bots = groups.runtime.bots.list()
  return group.members.flatMap((member) => bots.find((bot) => bot.id === member.botId) ?? [])
}

/** The other members, read as the turn is sent, so one that joined, left or paused shows at once. */
export function readBotGroupRoster(
  groups: BotGroupRuntime,
  group: Pick<BotGroup, 'members'>,
  selfBotId: string
): Promise<BotGroupRosterMember[]> {
  return Promise.all(
    groupBots(groups, group)
      .filter((bot) => bot.id !== selfBotId)
      .map(async (bot) => ({
        names: botMentionNames(bot),
        purpose: soulSpecialty(
          await localBotHomeFilesystem
            .readText(join(botHomeFolder(bot), 'SOUL.md'))
            .catch(() => null)
        ),
        paused: bot.paused === true
      }))
  )
}

export function botGroupRosterText(
  members: readonly BotGroupRosterMember[],
  remoteNames: readonly string[] = []
): string {
  const remote =
    remoteNames.length > 0
      ? `\nOn other computers, reached only by your owner's posts: ${remoteNames.map((name) => JSON.stringify(name)).join(', ')}.`
      : ''
  if (members.length === 0) {
    return `No other bot here can take work from you.${remote}`
  }
  const list = members.map(({ names: [name, ...handles], purpose, paused }) => {
    const notes = [...handles.map((handle) => `also @${handle}`), ...(paused ? ['paused'] : [])]
    return `- @${name}${notes.length > 0 ? ` (${notes.join(', ')})` : ''}${purpose ? `: ${JSON.stringify(purpose)}` : ''}`
  })
  return `Its other members, the only bots you can @, message or give a to-do from this room; no command is needed to find them:\n${list.join('\n')}${remote}`
}

export function requireBotGroupMember(
  groups: BotGroupRuntime,
  group: Pick<BotGroup, 'members'>,
  botId: string
): BotGroupMember {
  const member = group.members.find((entry) => entry.botId === botId)
  if (!member) {
    const names = groupBots(groups, group).map((bot) => JSON.stringify(bot.name))
    throw new Error(
      `That bot is not in this group. Its members are ${names.join(', ')}. Tell your owner if the work needs someone else.`
    )
  }
  return member
}
