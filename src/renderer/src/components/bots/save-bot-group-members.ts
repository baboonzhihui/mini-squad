import { translate } from '@/i18n/i18n'
import { callBotGroupRpc } from '@/lib/bot-group-rpc'
import { openBotGroup } from '@/lib/bot-group-catalog'
import { toast } from 'sonner'
import type { BotGroup } from '../../../../shared/bots/bot-group'
import type { Bot } from '../../../../shared/bot-types'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'
import { remoteRoster } from './bot-group-members-dialog-roster'
import { botErrorText } from './bot-presentation'

export async function saveBotGroupMembers({
  group,
  name,
  autoName,
  projectId,
  picked,
  order,
  allBots,
  canMix
}: {
  group?: BotGroup
  name: string
  /** The name only stands in until the group's first work names it. */
  autoName: boolean
  projectId: string
  picked: Bot[]
  order: string[]
  allBots: readonly Bot[]
  canMix: boolean
}): Promise<BotGroup> {
  const pickHosts = new Set(picked.map((bot) => bot.hostId))
  // A group whose bots share a computer lives there; one spanning computers lives here.
  const spans = pickHosts.size > 1 || (group?.remoteMembers?.length ?? 0) > 0
  const host = group ?? (spans ? { hostId: LOCAL_EXECUTION_HOST_ID } : picked[0])
  const local = picked.filter((bot) => bot.hostId === host.hostId)
  const remoteBots =
    canMix && host.hostId === LOCAL_EXECUTION_HOST_ID
      ? remoteRoster(order, allBots, group)
      : undefined
  const roster = {
    name: name.trim(),
    botIds: local.map((bot) => bot.id),
    // Sent only where a room spans computers, so a same-computer room's call is as before.
    ...(spans && remoteBots ? { remoteBots } : {})
  }
  const showProjectField = !group || group.hostId === LOCAL_EXECUTION_HOST_ID
  const { group: saved } = await callBotGroupRpc<{ group: BotGroup }>(
    host,
    group ? 'bots.groups.update' : 'bots.groups.create',
    group
      ? {
          groupId: group.id,
          revision: group.revision,
          ...roster,
          ...(showProjectField ? { projectId: projectId || null } : {})
        }
      : {
          ...roster,
          ...(autoName ? { autoName } : {}),
          ...(showProjectField && projectId ? { projectId } : {})
        }
  )
  return saved
}

/** Opens a group just made. It exists now, so a failed open is a toast with Retry: pressing
 *  Create again would make a second group. */
export function openCreatedGroup(group: BotGroup): void {
  void openBotGroup(group).catch((error: unknown) =>
    toast.error(
      translate('bots.groups.createdNotOpened', 'Created “{{name}}”, but couldn’t open it.', {
        name: group.name
      }),
      {
        id: `bot-group-open:${group.id}`,
        description: botErrorText(error),
        // Time to read which computer and reach Retry.
        duration: 10000,
        action: {
          label: translate('bots.groups.retryOpen', 'Retry'),
          onClick: () => openCreatedGroup(group)
        }
      }
    )
  )
}
