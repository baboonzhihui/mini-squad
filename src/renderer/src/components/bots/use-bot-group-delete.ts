import { botErrorText } from './bot-presentation'
import { toast } from 'sonner'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { useConfirmationDialog } from '@/components/dismiss/confirmation/confirmation-dialog-context'
import { deleteBotGroup, readBotGroupCodeLeft } from '@/lib/bot-group-catalog'
import type { BotGroupCodeLeft } from '../../../../shared/bots/bot-group-code'
import type { BotGroup } from '../../../../shared/bots/bot-group'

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
  return t(
    'bots.groups.deleteCodeUnsaved',
    'Its code is not all merged ({{what}}). It is not deleted: it stays on branch {{branch}}, in {{path}}.',
    { what: parts.join(' · ') || left.copy.branch, ...where }
  )
}

/** Confirms, then deletes; true once the group is gone. */
export function useBotGroupDelete(): (group: BotGroup) => Promise<boolean> {
  const t = useTranslate()
  const confirm = useConfirmationDialog()
  return async (group) => {
    const code = codeLeftText(await readBotGroupCodeLeft(group), t)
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
      confirmVariant: 'destructive'
    })
    if (!confirmed) {
      return false
    }
    try {
      await deleteBotGroup(group)
      return true
    } catch (error) {
      toast.error(botErrorText(error))
      return false
    }
  }
}
