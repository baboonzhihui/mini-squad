import { toast } from 'sonner'
import type { Translate } from '@/i18n/use-translate'
import { mergeBotGroup } from '@/lib/bot-group-catalog'
import type { CleanupMergeOutcome } from '../../../../../shared/squad/cleanup-overview'
import type { BotGroup } from '../../../../../shared/bots/bot-group'

function mergeRefusedText(
  outcome: Extract<CleanupMergeOutcome, { kind: 'refused' }>,
  target: string,
  t: Translate
): string {
  switch (outcome.reason) {
    case 'uncommitted':
      return t('cleanupPage.merge.uncommitted', 'It has files not committed. Commit them first.')
    case 'empty':
      return t('cleanupPage.merge.empty', 'It has nothing left to merge.')
    case 'conflict':
      return t(
        'cleanupPage.merge.conflict',
        'It conflicts with {{target}}. Nothing was merged and nothing changed.',
        { target }
      )
    case 'blocked':
      return t(
        'cleanupPage.merge.blocked',
        'Files not committed in the folder of {{target}} are in the way. Nothing changed.',
        { target }
      )
    case 'branch':
      return t('cleanupPage.merge.branch', 'It is not on its own branch right now.')
    case 'changed':
      return t('cleanupPage.merge.changed', 'It changed since you looked. Check it again.')
  }
}

/** Says how a merge ended; true when it is merged. */
export function reportMerge(outcome: CleanupMergeOutcome, target: string, t: Translate): boolean {
  if (outcome.kind === 'merged') {
    toast.success(t('cleanupPage.merge.done', 'Merged into {{target}}', { target }))
    return true
  }
  toast.error(t('cleanupPage.merge.failed', 'Not merged'), {
    description: mergeRefusedText(outcome, target, t)
  })
  return false
}

export async function mergeGroupAndReport(
  group: BotGroup,
  { head, target, thenArchive }: { head: string; target: string; thenArchive?: boolean },
  t: Translate
): Promise<boolean> {
  return reportMerge(await mergeBotGroup(group, head, thenArchive), target, t)
}
