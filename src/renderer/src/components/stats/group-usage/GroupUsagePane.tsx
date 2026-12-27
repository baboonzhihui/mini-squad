import { useState } from 'react'
import { Activity, DatabaseZap, RefreshCw, Repeat, Sparkles } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue
} from '@/components/ui/select'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { BOT_USAGE_RANGES, type BotUsageRange } from '../../../../../shared/bots/bot-group-usage'
import { ClaudeUsageLoadingState } from '../ClaudeUsageLoadingState'
import { StatCard } from '../StatCard'
import { StatsHostTooOldNotice } from '../StatsHostScope'
import { formatTokens, formatUpdatedAt } from '../usage-formatters'
import { GroupUsageInputBar } from './GroupUsageInputBar'
import { groupRow, GroupUsageTable, MemberModels } from './GroupUsageTable'
import { formatCacheShare, NO_NUMBER } from './group-usage-words'
import { useBotGroupUsage, type GroupUsageFilter } from './use-bot-group-usage'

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

/** What the groups' bots used, all together or one group at a time. */
export function GroupUsagePane({ hostName }: { hostName: string | null }): React.JSX.Element {
  const t = useTranslate()
  const intlLocale = useIntlLocale()
  const [filter, setFilter] = useState<GroupUsageFilter>({ range: '7d', groupId: null })
  const { groups, report, at, tooOld, failure, reading, refresh } = useBotGroupUsage(filter)
  const title = t('stats.groupUsage.title', 'Groups and bots')
  if (tooOld && hostName) {
    return <StatsHostTooOldNotice name={hostName} />
  }
  if (!report && !failure) {
    return <ClaudeUsageLoadingState title={title} />
  }
  const ranges: Record<BotUsageRange, string> = {
    today: t('stats.groupUsage.today', 'Today'),
    '7d': t('stats.groupUsage.last7', 'Last 7 days'),
    '30d': t('stats.groupUsage.last30', 'Last 30 days')
  }
  const picked = groups?.find((group) => group.id === filter.groupId)
  const shown = picked && report?.groups.find((group) => group.id === picked.id)
  const tokens = report?.tokens ?? null
  const allLabel = t('stats.groupUsage.allGroups', 'All groups')
  return (
    <div className="@container space-y-4 rounded-lg border border-border/60 bg-card/30 p-4">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold text-foreground">{title}</h3>
          <p className="mt-1 text-xs text-muted-foreground">
            {formatUpdatedAt(at ?? null, t, intlLocale)}
          </p>
          {failure ? (
            <p role="alert" className="mt-1 text-xs break-words text-destructive">
              {failure}
            </p>
          ) : null}
        </div>
        <Button
          variant="ghost"
          size="icon-xs"
          disabled={reading}
          onClick={refresh}
          aria-label={t('stats.groupUsage.refresh', 'Refresh')}
          title={t('stats.groupUsage.refresh', 'Refresh')}
        >
          <RefreshCw className={`size-3.5 ${reading ? 'animate-spin' : ''}`} />
        </Button>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Filter
          label={t('stats.groupUsage.group', 'Group')}
          value={filter.groupId ?? ALL}
          options={[
            { value: ALL, label: allLabel },
            ...(groups ?? []).map(({ id, name }) => ({ value: id, label: name }))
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
      {report && report.groups.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border/60 bg-card/30 px-4 py-6 text-sm text-muted-foreground">
          {t('stats.groupUsage.empty', 'There are no groups yet.')}
        </div>
      ) : report ? (
        <>
          <div className="grid grid-cols-2 gap-3 @2xl:grid-cols-4">
            <StatCard
              label={t('stats.groupUsage.calls', 'Model calls')}
              value={tokens ? tokens.calls.toLocaleString(intlLocale) : NO_NUMBER}
              icon={<Repeat className="size-4" />}
            />
            <StatCard
              label={t('stats.groupUsage.input', 'Total input')}
              value={tokens ? formatTokens(tokens.inputTokens, intlLocale) : NO_NUMBER}
              icon={<Sparkles className="size-4" />}
            />
            <StatCard
              label={t('stats.groupUsage.cacheShare', 'Read from cache')}
              value={formatCacheShare(tokens?.cacheReadShare ?? null, intlLocale)}
              icon={<DatabaseZap className="size-4" />}
            />
            <StatCard
              label={t('stats.groupUsage.output', 'Output')}
              value={tokens ? formatTokens(tokens.outputTokens, intlLocale) : NO_NUMBER}
              icon={<Activity className="size-4" />}
            />
          </div>
          {tokens ? <GroupUsageInputBar tokens={tokens} /> : null}
          <section className="rounded-lg border border-border/60 bg-card/40 p-4">
            {shown ? (
              <GroupUsageTable
                key={shown.id}
                nameHeading={t('stats.groupUsage.member', 'Bot')}
                rows={shown.members.map((member) => ({
                  key: member.botId ?? 'unnamed',
                  name:
                    (member.name ?? t('stats.groupUsage.goneBot', 'Deleted bot')) +
                    (member.former && member.name
                      ? ` ${t('stats.groupUsage.left', '(left)')}`
                      : ''),
                  tokens: member.tokens,
                  gaps: member.gaps,
                  detail: <MemberModels member={member} />
                }))}
              />
            ) : (
              <GroupUsageTable
                key={ALL}
                nameHeading={t('stats.groupUsage.group', 'Group')}
                rows={report.groups.map((group) =>
                  groupRow(group, () => setFilter({ range: filter.range, groupId: group.id }))
                )}
              />
            )}
            <p className="mt-3 text-xs text-muted-foreground">
              {t(
                'stats.groupUsage.about',
                'Read from the engines’ own records on this computer. Read from cache is cache reads over total input. “—” means there is no number, which is not zero.'
              )}
            </p>
          </section>
        </>
      ) : null}
    </div>
  )
}
