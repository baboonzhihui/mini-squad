import { botErrorText } from './bot-presentation'
import { toast } from 'sonner'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { useConfirmationDialog } from '@/components/dismiss/confirmation/confirmation-dialog-context'
import { deleteBotGroup, readBotGroupCleanup } from '@/lib/bot-group-catalog'
import type { CleanupSeen } from '../../../../shared/squad/cleanup-overview'
import type { BotGroupCodeLeft } from '../../../../shared/bots/bot-group-code'
import type { BotGroup } from '../../../../shared/bots/bot-group'

function codeLeftParts(
  left: Extract<BotGroupCodeLeft, { state: 'unsaved' }>,
  t: Translate
): string {
  const parts = [
    left.uncommitted > 0
      ? t('bots.groups.deleteCodeUncommitted', '{{count}} files not committed', {
          count: left.uncommitted,
          defaultValue_one: '{{count}} file not committed'
        })
      : null,
    left.unmerged > 0
      ? t('bots.groups.deleteCodeUnmerged', '{{count}} commits not merged', {
          count: left.unmerged,
          defaultValue_one: '{{count}} commit not merged'
        })
      : null,
    left.localFiles > 0
      ? t('bots.groups.deleteCodeLocal', '{{count}} local files that are only there', {
          count: left.localFiles,
          defaultValue_one: '{{count}} local file that is only there'
        })
      : null
  ].filter((part) => part !== null)
  return parts.join(' · ')
}

/** What becomes of the group's code: gone with it when merged, else left where it is. */
function codeLeftText(left: BotGroupCodeLeft, t: Translate): string | null {
  if (left.state === 'none') {
    return null
  }
  if (left.state === 'saved') {
    return t(
      'bots.groups.deleteCodeSaved',
      'Its code is all merged, so its own copy of the project and its branch are deleted too.'
    )
  }
  const where = { branch: left.copy.branch, path: left.copy.path }
  if (left.state === 'unknown') {
    return t(
      'bots.groups.deleteCodeUnknown',
      'Squad can’t tell whether its code is all merged, so nothing of it is deleted. It stays on branch {{branch}}, in {{path}}.',
      where
    )
  }
  return t(
    'bots.groups.deleteCodeUnsaved',
    'Its code is not all merged ({{what}}). It is not deleted: it stays on branch {{branch}}, in {{path}}.',
    { what: codeLeftParts(left, t), ...where }
  )
}

/** Confirms, then deletes; true once the group is gone. */
export function useBotGroupDelete(): (group: BotGroup) => Promise<boolean> {
  const t = useTranslate()
  const confirm = useConfirmationDialog()
  return async (group) => {
    const cleanup = await readBotGroupCleanup(group)
    const copy = group.code?.copy
    const left: BotGroupCodeLeft =
      cleanup?.code ?? (copy ? { state: 'unknown', copy } : { state: 'none' })
    const code = codeLeftText(left, t)
    const head = cleanup?.head
    const canDiscard = head && (left.state === 'unsaved' || left.state === 'unknown')
    let withCode = false
    const confirmed = await confirm({
      title: t('bots.groups.deleteTitle', 'Delete {{name}}?', { name: group.name }),
      description: [
        t(
          'bots.groups.deleteDescription',
          'This permanently deletes the group’s chat history and to-dos. Its bots are not deleted.'
        ),
        ...(code ? [code] : [])
      ].join('\n\n'),
      confirmLabel: t('bots.groups.deleteConfirm', 'Delete group'),
      confirmVariant: 'destructive',
      ...(canDiscard
        ? {
            // The dialog's one checkbox: it reports only when confirmed with it on.
            dontAskAgain: {
              label: t('bots.groups.deleteWithCode', 'Delete its code too'),
              onConfirmed: () => {
                withCode = true
              }
            }
          }
        : {})
    })
    if (!confirmed) {
      return false
    }
    let discardCode: CleanupSeen | undefined
    if (withCode && head && (left.state === 'unsaved' || left.state === 'unknown')) {
      const agreed = await confirm({
        title: t('bots.groups.discardCodeTitle', 'Delete code that is not merged?'),
        description:
          left.state === 'unsaved'
            ? t(
                'bots.groups.discardCodeLoses',
                'You lose: {{what}}. Branch {{branch}} is deleted with it. This can’t be undone.',
                { what: codeLeftParts(left, t), branch: left.copy.branch }
              )
            : t(
                'bots.groups.discardCodeUnknown',
                'Squad can’t tell what is in it. Everything on branch {{branch}} and in {{path}} is deleted. This can’t be undone.',
                { branch: left.copy.branch, path: left.copy.path }
              ),
        confirmLabel: t('bots.groups.discardCodeConfirm', 'Delete group and code'),
        confirmVariant: 'destructive'
      })
      if (!agreed) {
        return false
      }
      discardCode = {
        head,
        checkout:
          left.state === 'unsaved'
            ? { state: 'read', uncommitted: left.uncommitted, localFiles: left.localFiles }
            : { state: 'unknown' }
      }
    }
    try {
      const { codeKept } = await deleteBotGroup(group, discardCode)
      if (discardCode && codeKept) {
        toast.error(
          t(
            'bots.groups.discardCodeKept',
            'The group is deleted, but its code changed or is in use, so it was kept.'
          )
        )
      }
      return true
    } catch (error) {
      toast.error(botErrorText(error))
      return false
    }
  }
}
