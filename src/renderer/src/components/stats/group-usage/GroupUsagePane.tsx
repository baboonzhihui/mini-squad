import { useState } from 'react'
import { Activity, CloudUpload, RefreshCw, Repeat, Unplug } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { ClaudeUsageLoadingState } from '../ClaudeUsageLoadingState'
import { StatCard } from '../StatCard'
import { StatsHostTooOldNotice } from '../StatsHostScope'
import { formatTokens, formatUpdatedAt } from '../usage-formatters'
import { GroupUsageCacheDetails } from './GroupUsageCacheDetails'
import { GroupUsageFilters } from './GroupUsageFilters'
import { GroupUsageMembers } from './GroupUsageMembers'
import { GroupUsageSection } from './GroupUsageSection'
import { GroupUsageTable } from './GroupUsageTable'
import { GroupUsageTasks } from './GroupUsageTasks'
import { memberKey, memberName, spentCells, spentColumns } from './group-usage-rows'
import { formatUsageCell } from './group-usage-words'
import { useBotGroupUsage, type GroupUsageFilter } from './use-bot-group-usage'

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
  // While another group is being read, the numbers shown are still the last one's.
  const shown =
    filter.groupId === null ? undefined : report?.groups.find(({ id }) => id === filter.groupId)
  const tokens = report?.tokens ?? null
  const misses = report?.misses ?? null
  const groupHeading = t('stats.groupUsage.group', 'Group')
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
      <GroupUsageFilters filter={filter} groups={groups ?? []} onChange={setFilter} />
      {report && report.groups.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border/60 bg-card/30 px-4 py-6 text-sm text-muted-foreground">
          {t('stats.groupUsage.empty', 'There are no groups yet.')}
        </div>
      ) : report ? (
        <>
          <div className="grid grid-cols-2 gap-3 @2xl:grid-cols-4">
            <StatCard
              label={t('stats.groupUsage.uncached', 'Uncached input')}
              value={formatUsageCell(tokens?.uncachedInputTokens ?? null, 'tokens', intlLocale)}
              icon={<CloudUpload className="size-4" />}
            />
            <StatCard
              label={t('stats.groupUsage.output', 'Output')}
              value={formatUsageCell(tokens?.outputTokens ?? null, 'tokens', intlLocale)}
              icon={<Activity className="size-4" />}
            />
            <StatCard
              label={t('stats.groupUsage.calls', 'Model calls')}
              value={formatUsageCell(tokens?.calls ?? null, 'count', intlLocale)}
              icon={<Repeat className="size-4" />}
            />
            <StatCard
              label={
                misses?.calls
                  ? t('stats.groupUsage.missesSent', 'Cache misses, {{tokens}} sent again', {
                      tokens: formatTokens(misses.uncachedInputTokens, intlLocale)
                    })
                  : t('stats.groupUsage.misses', 'Cache misses')
              }
              value={formatUsageCell(misses?.calls ?? null, 'count', intlLocale)}
              icon={<Unplug className="size-4" />}
            />
          </div>
          {shown ? (
            <div key={shown.id} className="space-y-4">
              <GroupUsageTasks tasks={shown.tasks ?? []} unsorted={shown.unsorted} />
              <GroupUsageMembers members={shown.members} />
            </div>
          ) : (
            <GroupUsageSection title={t('stats.groupUsage.byGroup', 'By group')}>
              <GroupUsageTable
                nameHeading={groupHeading}
                columns={spentColumns(t, 'missTokens')}
                sortBy="uncached"
                rows={report.groups.map((group) => ({
                  key: group.id,
                  name: group.name,
                  cells: spentCells(group.tokens, group.misses),
                  gaps: group.gaps,
                  onOpen: () => setFilter({ range: filter.range, groupId: group.id })
                }))}
              />
            </GroupUsageSection>
          )}
          {tokens ? (
            <GroupUsageCacheDetails
              key={shown?.id}
              tokens={tokens}
              nameHeading={shown ? t('stats.groupUsage.member', 'Bot') : groupHeading}
              rows={
                shown
                  ? shown.members.map((member) => ({
                      key: memberKey(member),
                      name: memberName(member, t),
                      tokens: member.tokens
                    }))
                  : report.groups.map(({ id, name, tokens: used }) => ({
                      key: id,
                      name,
                      tokens: used
                    }))
              }
            />
          ) : null}
          <p className="text-xs text-muted-foreground">
            {t(
              'stats.groupUsage.source',
              'Read from the engines’ own records on this computer. Uncached input is fresh input and cache writes. “—” means there is no number, which is not zero.'
            )}
          </p>
        </>
      ) : null}
    </div>
  )
}
