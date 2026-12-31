import { toast } from 'sonner'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { botErrorText } from '@/components/bots/bot-presentation'
import { useBotGroupArchive } from '@/components/bots/use-bot-group-archive'
import { useBotGroupDelete } from '@/components/bots/use-bot-group-delete'
import { checkoutUnreadableText, codeLeftParts } from '@/components/bots/code/code-left-text'
import { mergeGroupAndReport } from '@/components/bots/code/group-merge'
import { openBotGroup, restoreBotGroup, setBotGroupKeep } from '@/lib/bot-group-catalog'
import {
  getBotGroupArchiveDaysRemaining,
  getBotGroupDeleteDaysRemaining,
  isBotGroupArchived
} from '@/lib/bot-group-cleanup'
import { useAppStore } from '@/store'
import type { BotGroup } from '../../../../../../shared/bots/bot-group'
import {
  BOT_GROUP_CLEANUP_DAY_MS,
  type BotGroupCleanupPolicy
} from '../../../../../../shared/bots/bot-group-cleanup-policy'
import type { CleanupGroup } from '../../../../../../shared/squad/cleanup-overview'
import { CleanupAction, CleanupRow } from './cleanup-row'
import type { PendingWork } from './use-pending-work'

export type GroupRowProps = {
  group: BotGroup
  cleanup: CleanupGroup | undefined
  policy: BotGroupCleanupPolicy | null
  now: number
  pending: PendingWork
  /** Reads the groups' code again. */
  onChanged: () => Promise<void>
}

function idleText(group: BotGroup, now: number, t: Translate): string {
  const since = Math.max(group.lastActivityAt ?? 0, group.archiveTimerResetAt ?? 0)
  if (since <= 0) {
    return t('cleanupPage.activityUnknown', 'Last activity unknown')
  }
  const days = Math.floor((now - since) / BOT_GROUP_CLEANUP_DAY_MS)
  return days < 1
    ? t('cleanupPage.activeToday', 'Active in the last day')
    : t('cleanupPage.idleDays', 'No activity for {{count}} days', {
        count: days,
        defaultValue_one: 'No activity for 1 day'
      })
}

function dueText({ group, policy, now }: GroupRowProps, t: Translate): string | null {
  if (group.keepFromCleanup) {
    return t('cleanupPage.kept', 'Kept')
  }
  if (!policy) {
    return null
  }
  if (isBotGroupArchived(group)) {
    const days = getBotGroupDeleteDaysRemaining(group, policy, now)
    return days === null
      ? null
      : days === 0
        ? t('cleanupPage.deletesSoon', 'Deleted at the next cleanup')
        : t('cleanupPage.deletesIn', 'Deleted in {{count}} days', {
            count: days,
            defaultValue_one: 'Deleted in 1 day'
          })
  }
  const days = getBotGroupArchiveDaysRemaining(group, policy, now, null)
  return days === null
    ? null
    : days === 0
      ? t('cleanupPage.archivesSoon', 'Archived at the next cleanup')
      : t('cleanupPage.archivesIn', 'Archived in {{count}} days', {
          count: days,
          defaultValue_one: 'Archived in 1 day'
        })
}

function codeReason({ code }: CleanupGroup, t: Translate): string | null {
  return code.state === 'unsaved'
    ? codeLeftParts(code, t)
    : code.state === 'unknown'
      ? checkoutUnreadableText(t)
      : null
}

const joined = (...parts: (string | null | undefined)[]): string =>
  parts.filter(Boolean).join(' · ')

/** Opens the group from Settings, at its changes when it has code of its own. */
function viewGroup(group: BotGroup): void {
  void openBotGroup(group)
    .then(() => {
      const { setRightSidebarTab, setRightSidebarOpen } = useAppStore.getState()
      if (group.code?.copy) {
        setRightSidebarTab('source-control')
        setRightSidebarOpen(true)
      }
    })
    .catch((error: unknown) => toast.error(botErrorText(error)))
}

function useGroupAction({ group, pending, onChanged }: GroupRowProps) {
  return (work: () => Promise<unknown>): void =>
    pending.run(`group:${group.id}`, async () => {
      try {
        await work()
        await onChanged()
      } catch (error) {
        toast.error(botErrorText(error))
      }
    })
}

export function NeedsYouGroupRow(props: GroupRowProps): React.JSX.Element {
  const t = useTranslate()
  const act = useGroupAction(props)
  const deleteGroup = useBotGroupDelete()
  const { group, cleanup, pending } = props
  const busy = pending.isPending(`group:${group.id}`)
  const code = cleanup?.code
  const merge =
    code?.state === 'unsaved' && code.unmerged > 0 && code.uncommitted === 0 && cleanup?.head
      ? { head: cleanup.head, target: code.copy.target }
      : null
  return (
    <CleanupRow
      name={group.name}
      busy={busy}
      kind={
        isBotGroupArchived(group)
          ? t('cleanupPage.archivedGroup', 'Archived group')
          : t('cleanupPage.group', 'Group')
      }
      reason={joined(
        cleanup ? codeReason(cleanup, t) : null,
        cleanup?.waitsForOwner
          ? t('cleanupPage.waitsForYou', 'A question waits for your answer')
          : null
      )}
      actions={
        <>
          {merge ? (
            <CleanupAction
              label={t('cleanupPage.merge.action', 'Merge')}
              name={group.name}
              tone="main"
              disabled={busy}
              onClick={() => act(() => mergeGroupAndReport(group, merge, t))}
            />
          ) : null}
          <CleanupAction
            label={t('cleanupPage.view', 'View')}
            name={group.name}
            onClick={() => viewGroup(group)}
          />
          {isBotGroupArchived(group) ? (
            <CleanupAction
              label={t('cleanupPage.restore', 'Restore')}
              name={group.name}
              disabled={busy}
              onClick={() => act(() => restoreBotGroup(group))}
            />
          ) : null}
          <CleanupAction
            label={t('cleanupPage.delete', 'Delete')}
            name={group.name}
            tone="delete"
            disabled={busy}
            onClick={() => act(() => deleteGroup(group))}
          />
        </>
      }
    />
  )
}

export function InProgressGroupRow(props: GroupRowProps): React.JSX.Element {
  const t = useTranslate()
  const act = useGroupAction(props)
  const archiveGroup = useBotGroupArchive()
  const { group, cleanup, now, pending } = props
  const busy = pending.isPending(`group:${group.id}`)
  const kept = Boolean(group.keepFromCleanup)
  return (
    <CleanupRow
      name={group.name}
      busy={busy}
      reason={joined(
        idleText(group, now, t),
        dueText(props, t),
        cleanup ? codeReason(cleanup, t) : null
      )}
      actions={
        <>
          <CleanupAction
            label={t('cleanupPage.view', 'View')}
            name={group.name}
            onClick={() => viewGroup(group)}
          />
          <CleanupAction
            label={
              kept ? t('bots.groups.unkeepMenu', 'Stop keeping') : t('cleanupPage.keep', 'Keep')
            }
            name={group.name}
            disabled={busy}
            onClick={() => act(() => setBotGroupKeep(group, !kept))}
          />
          <CleanupAction
            label={t('cleanupPage.archive', 'Archive')}
            name={group.name}
            disabled={busy}
            onClick={() => act(() => archiveGroup(group))}
          />
        </>
      }
    />
  )
}

export function ArchivedGroupRow(props: GroupRowProps): React.JSX.Element {
  const t = useTranslate()
  const act = useGroupAction(props)
  const deleteGroup = useBotGroupDelete()
  const { group, cleanup, pending } = props
  const busy = pending.isPending(`group:${group.id}`)
  return (
    <CleanupRow
      name={group.name}
      busy={busy}
      kind={t('cleanupPage.group', 'Group')}
      reason={joined(
        dueText(props, t) ?? t('cleanupPage.notDeleted', 'Not deleted by itself'),
        cleanup?.code.state === 'saved' ? t('cleanupPage.codeMerged', 'Code all merged') : null
      )}
      actions={
        <>
          <CleanupAction
            label={t('cleanupPage.view', 'View')}
            name={group.name}
            onClick={() => viewGroup(group)}
          />
          <CleanupAction
            label={t('cleanupPage.restore', 'Restore')}
            name={group.name}
            disabled={busy}
            onClick={() => act(() => restoreBotGroup(group))}
          />
          <CleanupAction
            label={t('cleanupPage.delete', 'Delete')}
            name={group.name}
            tone="delete"
            disabled={busy}
            onClick={() => act(() => deleteGroup(group))}
          />
        </>
      }
    />
  )
}
