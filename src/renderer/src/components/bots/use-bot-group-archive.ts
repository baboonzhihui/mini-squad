import { toast } from 'sonner'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { useConfirmationDialog } from '@/components/dismiss/confirmation/confirmation-dialog-context'
import { archiveBotGroup, readBotGroupCleanup } from '@/lib/bot-group-catalog'
import type { BotGroup } from '../../../../shared/bots/bot-group'
import type { CleanupGroup } from '../../../../shared/squad/cleanup-overview'
import { botErrorText } from './bot-presentation'
import { codeLeftParts } from './code/code-left-text'
import { mergeGroupAndReport } from './code/group-merge'

function todoText(openTodos: number, t: Translate): string {
  return openTodos > 0
    ? t('bots.groups.archiveTodosOpen', '{{count}} to-dos are not done.', {
        count: openTodos,
        defaultValue_one: '{{count}} to-do is not done.'
      })
    : t('bots.groups.archiveTodosNone', 'No to-dos are left.')
}

function codeText({ code }: CleanupGroup, t: Translate): string {
  switch (code.state) {
    case 'none':
      return t('bots.groups.archiveCodeNone', 'It has no code of its own to merge.')
    case 'saved':
      return t('bots.groups.archiveCodeSaved', 'Its code is all committed and merged.')
    case 'unknown':
      return t(
        'bots.groups.archiveCodeUnknown',
        'Squad can’t tell whether its code is all merged. It stays as it is.'
      )
    case 'unsaved':
      return [
        t('bots.groups.archiveCodeUnsaved', 'Not all its code is in {{target}}: {{what}}.', {
          target: code.copy.target,
          what: codeLeftParts(code, t)
        }),
        code.unmerged > 0 && code.uncommitted > 0
          ? t(
              'bots.groups.archiveCommitFirst',
              'Its files have to be committed before it can be merged.'
            )
          : null
      ]
        .filter(Boolean)
        .join('\n')
  }
}

/** Shows what is left open in the group, then archives it, merging its code first if asked to; true
 *  once it is archived. */
export function useBotGroupArchive(): (group: BotGroup) => Promise<boolean> {
  const t = useTranslate()
  const confirm = useConfirmationDialog()
  return async (group) => {
    const cleanup = await readBotGroupCleanup(group)
    const code = cleanup?.code
    const mergeable =
      code?.state === 'unsaved' && code.unmerged > 0 && code.uncommitted === 0 && cleanup?.head
        ? { head: cleanup.head, target: code.copy.target }
        : null
    let archiveOnly = false
    const confirmed = await confirm({
      title: t('bots.groups.archiveTitle', 'Archive {{name}}?', { name: group.name }),
      description: [
        ...(cleanup
          ? [todoText(cleanup.openTodos, t), codeText(cleanup, t)]
          : [
              t(
                'bots.groups.archiveUnread',
                'Squad couldn’t read its to-dos and code. Archiving changes neither.'
              )
            ]),
        '',
        t('bots.groups.archiveRestorable', 'You can restore it any time from Archived.')
      ].join('\n'),
      confirmLabel: mergeable
        ? t('bots.groups.mergeAndArchive', 'Merge and archive')
        : t('bots.groups.archiveMenu', 'Archive group'),
      ...(mergeable
        ? {
            alternative: {
              label: t('bots.groups.archiveOnly', 'Archive only'),
              onChosen: () => {
                archiveOnly = true
              }
            }
          }
        : {})
    })
    if (!confirmed) {
      return false
    }
    try {
      if (mergeable && !archiveOnly) {
        return await mergeGroupAndReport(group, { ...mergeable, thenArchive: true }, t)
      }
      await archiveBotGroup(group)
      return true
    } catch (error) {
      toast.error(botErrorText(error))
      return false
    }
  }
}
