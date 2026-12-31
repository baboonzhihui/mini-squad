import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import type { BotGroupUsage, BotUsageTask } from '../../../../../shared/bots/bot-group-usage'
import { GroupUsageSection } from './GroupUsageSection'
import { GroupUsageTable, type GroupUsageRow } from './GroupUsageTable'
import { memberKey, memberName, spentCells, spentColumns, type SpentKey } from './group-usage-rows'

/** Each message a person sent, with all the work that followed from it. */
export function GroupUsageTasks({
  tasks,
  unsorted
}: {
  tasks: readonly BotUsageTask[]
  unsorted: BotGroupUsage['unsorted']
}): React.JSX.Element {
  const t = useTranslate()
  const intlLocale = useIntlLocale()
  const rows = tasks.map((task): GroupUsageRow<SpentKey> => {
    const notes = [
      new Date(task.at).toLocaleString(intlLocale, { dateStyle: 'medium', timeStyle: 'short' }),
      ...(task.automation ? [t('stats.groupUsage.automation', 'Automation')] : []),
      ...(task.partial
        ? [t('stats.groupUsage.partial', 'Began earlier: only this time is counted')]
        : [])
    ]
    return {
      key: task.id,
      name: task.text || t('stats.groupUsage.imagesOnly', 'Images only'),
      cells: spentCells(task.tokens, task.misses, task.durationMs),
      detail: <span>{notes.join(' · ')}</span>,
      parts: task.members.map((member) => ({
        key: memberKey(member),
        name: memberName(member, t),
        cells: spentCells(member.tokens, member.misses, member.durationMs)
      }))
    }
  })
  if (unsorted?.tokens?.calls) {
    rows.push({
      key: 'unsorted',
      name: t('stats.groupUsage.unsorted', "Can't be sorted"),
      cells: spentCells(unsorted.tokens, unsorted.misses),
      detail: (
        <span>
          {t('stats.groupUsage.unsortedAbout', 'Calls that can’t be told to be one task’s')}
        </span>
      ),
      last: true
    })
  }
  return (
    <GroupUsageSection
      title={t('stats.groupUsage.tasks', 'By task')}
      about={t(
        'stats.groupUsage.tasksAbout',
        'A message you send is one task, with the hand-offs, questions and answers after it.'
      )}
    >
      {rows.length > 0 ? (
        <GroupUsageTable
          nameHeading={t('stats.groupUsage.task', 'Task')}
          columns={spentColumns(t, 'duration')}
          rows={rows}
        />
      ) : (
        <p className="py-2 text-sm text-muted-foreground">
          {t('stats.groupUsage.noTasks', 'No tasks in this time.')}
        </p>
      )}
    </GroupUsageSection>
  )
}
