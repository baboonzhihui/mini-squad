import React from 'react'
import { Pin, PinOff, Trash2, Users } from 'lucide-react'
import { toast } from 'sonner'
import { useTranslate } from '@/i18n/use-translate'
import { openBotGroup, restoreBotGroup, setBotGroupKeep } from '@/lib/bot-group-catalog'
import { getBotGroupDeleteDaysRemaining } from '@/lib/bot-group-cleanup'
import { botErrorText } from '@/components/bots/bot-presentation'
import { useBotGroupDelete } from '@/components/bots/use-bot-group-delete'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import type { BotGroupCleanupPolicy } from '../../../../../shared/bots/bot-group-cleanup-policy'
import type { ArchivedBotGroupItem } from './archived-workspace-list'

const ArchivedBotGroupRow = React.memo(function ArchivedBotGroupRow({
  item,
  hostLabel,
  cleanupPolicy,
  now,
  busy,
  onRunAction
}: {
  item: ArchivedBotGroupItem
  hostLabel: string | undefined
  cleanupPolicy: BotGroupCleanupPolicy
  now: number
  busy: boolean
  onRunAction: (key: string, work: () => Promise<unknown>) => Promise<void>
}): React.JSX.Element {
  const t = useTranslate()
  const deleteGroup = useBotGroupDelete()
  const kept = Boolean(item.group.keepFromCleanup)
  const meta = (() => {
    if (kept) {
      return t('sidebar.archivedWorkspaces.groupKept', 'Kept')
    }
    if (!cleanupPolicy.autoDelete.enabled) {
      return null
    }
    const days = getBotGroupDeleteDaysRemaining(item.group, cleanupPolicy, now)
    if (days === null) {
      return null
    }
    if (days === 0) {
      return t('sidebar.archivedWorkspaces.groupDeleteSoon', 'Due soon')
    }
    return t('sidebar.archivedWorkspaces.groupDeletesInDays', 'Deletes in {{count}}d', {
      count: days
    })
  })()
  const metaLabel = [meta, hostLabel].filter(Boolean).join(' · ')
  const keepLabel = kept
    ? t('bots.groups.unkeepMenu', 'Stop keeping')
    : t('bots.groups.keepMenu', 'Keep (skip auto-cleanup)')
  const deleteLabel = t('sidebar.archivedWorkspaces.deleteGroupAriaLabel', 'Delete {{name}}', {
    name: item.name
  })
  return (
    <li
      data-testid="archived-bot-group"
      className="group/archived-workspace flex h-7 min-w-0 items-center gap-1.5 rounded-md pl-1.5 pr-0.5 transition-colors hover:bg-worktree-sidebar-accent focus-within:bg-worktree-sidebar-accent"
    >
      <Users className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
      <button
        type="button"
        onClick={() =>
          void openBotGroup(item.group).catch((error: unknown) => toast.error(botErrorText(error)))
        }
        className="min-w-0 flex-1 truncate rounded-sm text-left text-[13px] leading-4 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-worktree-sidebar-ring"
      >
        {item.name}
      </button>
      {metaLabel ? (
        <span className="min-w-0 max-w-[45%] shrink truncate text-3xs leading-none text-muted-foreground tabular-nums can-hover:group-hover/archived-workspace:hidden group-focus-within/archived-workspace:hidden">
          {metaLabel}
        </span>
      ) : null}
      <span className="hidden shrink-0 items-center gap-0.5 can-hover:group-hover/archived-workspace:flex group-focus-within/archived-workspace:flex [@media(hover:none)]:flex">
        <Button
          type="button"
          variant="ghost"
          size="xs"
          disabled={busy}
          aria-label={
            hostLabel
              ? t(
                  'sidebar.archivedWorkspaces.restoreOnHostAriaLabel',
                  'Restore {{name}} on {{host}}',
                  { name: item.name, host: hostLabel }
                )
              : t('sidebar.archivedWorkspaces.restoreAriaLabel', 'Restore {{name}}', {
                  name: item.name
                })
          }
          onClick={() => void onRunAction(item.key, () => restoreBotGroup(item.group))}
          className="shrink-0"
        >
          {t('sidebar.archivedWorkspaces.restore', 'Restore')}
        </Button>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              disabled={busy}
              aria-label={keepLabel}
              onClick={() => void onRunAction(item.key, () => setBotGroupKeep(item.group, !kept))}
            >
              {kept ? <PinOff /> : <Pin />}
            </Button>
          </TooltipTrigger>
          <TooltipContent side="top" sideOffset={4}>
            {keepLabel}
          </TooltipContent>
        </Tooltip>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button
              type="button"
              variant="ghost-muted-destructive"
              size="icon-xs"
              disabled={busy}
              aria-label={deleteLabel}
              onClick={() => void onRunAction(item.key, () => deleteGroup(item.group))}
            >
              <Trash2 />
            </Button>
          </TooltipTrigger>
          <TooltipContent side="top" sideOffset={4}>
            {t('bots.groups.deleteGroup', 'Delete group')}
          </TooltipContent>
        </Tooltip>
      </span>
    </li>
  )
})

export default ArchivedBotGroupRow
