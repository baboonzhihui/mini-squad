import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { useTranslate } from '@/i18n/use-translate'
import type { BotGroup } from '../../../../../shared/bots/bot-group'
import { BOT_USAGE_RANGES, type BotUsageRange } from '../../../../../shared/bots/bot-group-usage'
import type { GroupUsageFilter } from './use-bot-group-usage'

const ALL = 'all'
const FIRST = 'first'

function Filter({
  label,
  value,
  options,
  onChange
}: {
  label: string
  value: string
  options: readonly { value: string; label: string }[]
  onChange: (value: string) => void
}): React.JSX.Element {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger size="sm" className="max-w-52 min-w-28" aria-label={label}>
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}

/** Which group, conversation and time the numbers are for. */
export function GroupUsageFilters({
  filter,
  groups,
  onChange: setFilter
}: {
  filter: GroupUsageFilter
  groups: readonly BotGroup[]
  onChange: (filter: GroupUsageFilter) => void
}): React.JSX.Element {
  const t = useTranslate()
  const ranges: Record<BotUsageRange, string> = {
    today: t('stats.groupUsage.today', 'Today'),
    '7d': t('stats.groupUsage.last7', 'Last 7 days'),
    '30d': t('stats.groupUsage.last30', 'Last 30 days')
  }
  const picked = groups.find((group) => group.id === filter.groupId)
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Filter
        label={t('stats.groupUsage.group', 'Group')}
        value={filter.groupId ?? ALL}
        options={[
          { value: ALL, label: t('stats.groupUsage.allGroups', 'All groups') },
          ...groups.map(({ id, name }) => ({ value: id, label: name }))
        ]}
        onChange={(value) =>
          setFilter({ range: filter.range, groupId: value === ALL ? null : value })
        }
      />
      {picked?.threads?.length ? (
        <Filter
          label={t('stats.groupUsage.thread', 'Conversation')}
          value={filter.threadId === undefined ? ALL : (filter.threadId ?? FIRST)}
          options={[
            { value: ALL, label: t('stats.groupUsage.allThreads', 'All conversations') },
            { value: FIRST, label: t('stats.groupUsage.firstThread', 'First conversation') },
            ...picked.threads.map((thread) => ({
              value: thread.id,
              label: thread.title || t('stats.groupUsage.untitled', 'Untitled conversation')
            }))
          ]}
          onChange={(value) =>
            setFilter({
              range: filter.range,
              groupId: filter.groupId,
              ...(value === ALL ? {} : { threadId: value === FIRST ? null : value })
            })
          }
        />
      ) : null}
      <Filter
        label={t('stats.groupUsage.range', 'Time')}
        value={filter.range}
        options={BOT_USAGE_RANGES.map((range) => ({ value: range, label: ranges[range] }))}
        onChange={(value) => {
          const range = BOT_USAGE_RANGES.find((entry) => entry === value)
          if (range) {
            setFilter({ ...filter, range })
          }
        }}
      />
    </div>
  )
}
