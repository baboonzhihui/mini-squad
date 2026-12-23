import { useTranslate } from '@/i18n/use-translate'
import React, { useState } from 'react'
import type { BotGroup } from '../../../../shared/bots/bot-group'
import { findBotGroupRoom } from '../../../../shared/bots/bot-group'
import { useBots, useBotHomeWorkspaces } from '@/lib/bot-catalog'
import { useAppStore } from '@/store'
import { selectFrontTab } from '@/store/slices/tabs/active-tab-selection'
import { BotGroupRow } from '@/components/bots/BotGroupRow'
import { LazyBotGroupMembersDialog } from '@/components/bots/lazy-bot-dialogs'
import { useBotGroupDelete } from '@/components/bots/use-bot-group-delete'
import { useUnboundProjectGroups } from '@/components/bots/use-unbound-project-groups'

/** Unbound groups: shown at the top of the Projects section until they are bound to a project. */
export function SidebarUnboundProjectGroups(): React.JSX.Element | null {
  const t = useTranslate()
  const groups = useUnboundProjectGroups()
  const bots = useBots()
  const homes = useBotHomeWorkspaces(bots, groups)
  const [editing, setEditing] = useState<BotGroup | null>(null)
  const deleteGroup = useBotGroupDelete()
  const activeRoomId = useAppStore((state) => {
    const tab = selectFrontTab(state)
    return tab?.contentType === 'room' ? tab.entityId : null
  })
  if (groups.length === 0) {
    return null
  }
  return (
    <div className="px-1 pb-1" data-sidebar-unbound-project-groups="">
      <div className="px-2 py-1 text-xs font-medium text-muted-foreground">
        {t('bots.groups.unboundHeading', 'Independent groups')}
      </div>
      {groups.map((group) => {
        const home = homes.find((candidate) => candidate.id === group.folderWorkspaceId)
        if (!home) {
          return null
        }
        const members = bots.filter(
          (bot) =>
            bot.hostId === group.hostId && group.members.some((member) => member.botId === bot.id)
        )
        return (
          <React.Fragment key={`${group.hostId}/${group.id}`}>
            <BotGroupRow
              group={group}
              home={home}
              members={members}
              isActive={activeRoomId !== null && findBotGroupRoom([group], activeRoomId) !== null}
              onOpen={() => undefined}
              onManageMembers={() => setEditing(group)}
              onDelete={() => void deleteGroup(group)}
            />
          </React.Fragment>
        )
      })}
      {editing ? (
        <LazyBotGroupMembersDialog group={editing} onClose={() => setEditing(null)} />
      ) : null}
    </div>
  )
}
