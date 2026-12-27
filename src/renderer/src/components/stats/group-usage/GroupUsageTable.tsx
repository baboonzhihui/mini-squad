import { useState } from 'react'
import { ArrowDown, ArrowUp } from 'lucide-react'
import { AgentIcon } from '@/components/agent/icons/AgentIcon'
import { botAgentLabel } from '@/components/bots/bot-presentation'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import { modelNameBesideIcon } from '../../../../../shared/agent-session/options/model-name-beside-icon'
import { isBotAgent } from '../../../../../shared/bot-types'
import type {
  BotGroupUsage,
  BotUsageGap,
  BotUsageMember,
  BotUsageTokens
} from '../../../../../shared/bots/bot-group-usage'
import { formatTokens } from '../usage-formatters'
import { formatCacheShare, groupUsageGapText, NO_NUMBER } from './group-usage-words'

export type GroupUsageRow = {
  key: string
  name: string
  tokens: BotUsageTokens | null
  gaps: readonly BotUsageGap[]
  detail?: React.ReactNode
  onOpen?: () => void
}

type Column = keyof BotUsageTokens
const COLUMNS = [
  'calls',
  'inputTokens',
  'cacheReadShare',
  'cacheReadTokens',
  'cacheWriteTokens',
  'freshInputTokens',
  'outputTokens'
] as const satisfies readonly Column[]

/** What a bot ran on: its engine's icon and the model, or how many. */
export function MemberModels({ member }: { member: BotUsageMember }): React.JSX.Element | null {
  const t = useTranslate()
  // A bot with only gaps has its engine named in them.
  const agent = member.models[0]?.agent
  if (!agent || !isBotAgent(agent)) {
    return null
  }
  const label = botAgentLabel(agent)
  const names = member.models.flatMap(({ model }) => (model ? [model] : []))
  return (
    <span className="flex min-w-0 items-center gap-1" title={[label, ...names].join(' · ')}>
      <AgentIcon agent={agent} size={12} className="shrink-0" />
      <span className="sr-only">{label}</span>
      {names[0] ? <span className="truncate">{modelNameBesideIcon(names[0], label)}</span> : null}
      {names.length > 1 ? (
        <span className="shrink-0">
          {t('stats.groupUsage.moreModels', '+{{more}}', { more: names.length - 1 })}
        </span>
      ) : null}
    </span>
  )
}

export function groupRow(group: BotGroupUsage, onOpen: () => void): GroupUsageRow {
  return { key: group.id, name: group.name, tokens: group.tokens, gaps: group.gaps, onOpen }
}

/** Usage side by side, largest first until a heading is picked. */
export function GroupUsageTable({
  nameHeading,
  rows
}: {
  nameHeading: string
  rows: readonly GroupUsageRow[]
}): React.JSX.Element {
  const t = useTranslate()
  const intlLocale = useIntlLocale()
  const [sort, setSort] = useState<{ by: Column; up: boolean }>({ by: 'inputTokens', up: false })
  const headings: Record<(typeof COLUMNS)[number], string> = {
    calls: t('stats.groupUsage.calls', 'Model calls'),
    inputTokens: t('stats.groupUsage.input', 'Total input'),
    cacheReadShare: t('stats.groupUsage.cacheShare', 'Read from cache'),
    cacheReadTokens: t('stats.groupUsage.cacheRead', 'Cache reads'),
    cacheWriteTokens: t('stats.groupUsage.cacheWrite', 'Cache writes'),
    freshInputTokens: t('stats.groupUsage.fresh', 'Fresh input'),
    outputTokens: t('stats.groupUsage.output', 'Output')
  }
  // Without a number a row goes last either way: it is neither the least nor the most.
  const value = (row: GroupUsageRow): number | null => row.tokens?.[sort.by] ?? null
  const sorted = rows.toSorted((left, right) => {
    const [a, b] = [value(left), value(right)]
    if (a === null || b === null) {
      return Number(a === null) - Number(b === null)
    }
    return sort.up ? a - b : b - a
  })
  const cell = ({ tokens }: GroupUsageRow, column: (typeof COLUMNS)[number]): string => {
    const number = tokens?.[column] ?? null
    if (number === null) {
      return NO_NUMBER
    }
    return column === 'cacheReadShare'
      ? formatCacheShare(number, intlLocale)
      : column === 'calls'
        ? number.toLocaleString(intlLocale)
        : formatTokens(number, intlLocale)
  }
  return (
    <div className="overflow-x-auto">
      <table className="min-w-full text-sm">
        <thead>
          <tr className="border-b border-border/60 text-xs text-muted-foreground">
            <th scope="col" className="px-1.5 py-2 text-left font-medium">
              {nameHeading}
            </th>
            {COLUMNS.map((column) => {
              const active = sort.by === column
              const Arrow = sort.up ? ArrowUp : ArrowDown
              return (
                <th
                  key={column}
                  scope="col"
                  aria-sort={active ? (sort.up ? 'ascending' : 'descending') : undefined}
                  className="px-1.5 py-2 text-right font-medium whitespace-nowrap"
                >
                  <button
                    type="button"
                    className={cn(
                      'inline-flex items-center gap-1 rounded-sm hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring',
                      active && 'text-foreground'
                    )}
                    onClick={() => setSort({ by: column, up: active ? !sort.up : false })}
                  >
                    {active ? <Arrow className="size-3" aria-hidden /> : null}
                    {headings[column]}
                  </button>
                </th>
              )
            })}
          </tr>
        </thead>
        <tbody>
          {sorted.map((row) => (
            <tr key={row.key} className="border-b border-border/40 last:border-b-0">
              <td className="max-w-44 px-1.5 py-2">
                {row.onOpen ? (
                  <button
                    type="button"
                    className="block max-w-full truncate rounded-sm text-left font-medium text-foreground hover:underline focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                    onClick={row.onOpen}
                  >
                    {row.name}
                  </button>
                ) : (
                  <span className="block truncate font-medium text-foreground">{row.name}</span>
                )}
                {row.detail || row.gaps.length > 0 ? (
                  <span className="mt-0.5 flex min-w-0 flex-col gap-0.5 text-xs text-muted-foreground">
                    {row.detail}
                    {row.gaps.map((gap) => (
                      <span
                        key={`${gap.agent}:${gap.reason}`}
                        className="text-status-warning-text break-words"
                      >
                        {groupUsageGapText(gap, t)}
                      </span>
                    ))}
                  </span>
                ) : null}
              </td>
              {COLUMNS.map((column) => (
                <td
                  key={column}
                  className={cn(
                    'px-1.5 py-2 text-right align-top whitespace-nowrap tabular-nums',
                    sort.by === column ? 'text-foreground' : 'text-muted-foreground'
                  )}
                >
                  {cell(row, column)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
