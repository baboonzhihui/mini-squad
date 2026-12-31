import { MessageSquareShare, Users } from 'lucide-react'
import { DropdownMenuItem, DropdownMenuSeparator } from '@/components/ui/dropdown-menu'
import { useTranslate } from '@/i18n/use-translate'
import { useBots, useBotsEnabled } from '@/lib/bot-catalog'
import type { GitHubWorkItem } from '../../../../../shared/github/work-items/work-item-types'
import { askManagerForGroup } from './ask-manager-for-group'
import { openSendTaskToBot } from './send-task-to-bot-open'

/** What a GitHub task's row menu offers with bots on: a group for it, or one bot. */
export function GitHubTaskBotMenuItems({
  item
}: {
  item: GitHubWorkItem
}): React.JSX.Element | null {
  const t = useTranslate()
  const enabled = useBotsEnabled()
  const hasBots = useBots(enabled).length > 0
  if (!enabled) {
    return null
  }
  return (
    <>
      <DropdownMenuSeparator />
      <DropdownMenuItem onSelect={() => askManagerForGroup(item, item.repoId)}>
        <Users className="size-4" />
        {item.type === 'pr'
          ? t('bots.sendTask.groupForPr', 'Make a group for this pull request…')
          : t('bots.sendTask.groupForIssue', 'Make a group for this issue…')}
      </DropdownMenuItem>
      {hasBots ? (
        <DropdownMenuItem onSelect={() => openSendTaskToBot(item)}>
          <MessageSquareShare className="size-4" />
          {t('bots.sendTask.menu', 'Send to a bot…')}
        </DropdownMenuItem>
      ) : null}
    </>
  )
}
