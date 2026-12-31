import { Fragment, useState } from 'react'
import { ArrowDown, ArrowUp, ChevronRight } from 'lucide-react'
import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import { cn } from '@/lib/class-names'
import type { BotUsageGap } from '../../../../../shared/bots/bot-group-usage'
import { formatUsageCell, groupUsageGapText, type UsageCellKind } from './group-usage-words'

export type GroupUsageColumn<Key extends string> = { key: Key; label: string; kind: UsageCellKind }

export type GroupUsageRow<Key extends string> = {
  key: string
  name: string
  cells: Readonly<Record<Key, number | null>>
  detail?: React.ReactNode
  gaps?: readonly BotUsageGap[]
  onOpen?: () => void
  /** Stays below the others however they are sorted. */
  last?: true
  /** What it is made of, shown under it once opened. */
  parts?: readonly GroupUsageRow<Key>[]
}

const NAME_BUTTON =
  'rounded-sm text-left font-medium text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring'

function NameCell<Key extends string>({
  row,
  part,
  open,
  onToggle
}: {
  row: GroupUsageRow<Key>
  part: boolean
  open: boolean
  onToggle: () => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <td className={cn('w-full max-w-0 min-w-36 px-1.5 py-2 align-top', part && 'pl-7')}>
      {row.parts?.length ? (
        <button
          type="button"
          aria-expanded={open}
          className={cn(NAME_BUTTON, 'flex max-w-full items-center gap-1')}
          onClick={onToggle}
        >
          <ChevronRight
            aria-hidden
            className={cn('size-3.5 shrink-0 text-muted-foreground', open && 'rotate-90')}
          />
          <span className="truncate">{row.name}</span>
        </button>
      ) : row.onOpen ? (
        <button
          type="button"
          className={cn(NAME_BUTTON, 'block max-w-full truncate hover:underline')}
          onClick={row.onOpen}
        >
          {row.name}
        </button>
      ) : (
        <span
          className={cn('block truncate', part ? 'text-foreground' : 'font-medium text-foreground')}
        >
          {row.name}
        </span>
      )}
      {row.detail || row.gaps?.length ? (
        <span
          className={cn(
            'mt-0.5 flex min-w-0 flex-col gap-0.5 text-xs text-muted-foreground',
            row.parts?.length && 'pl-[18px]'
          )}
        >
          {row.detail}
          {row.gaps?.map((gap) => (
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
  )
}

/** Usage side by side: in the order given until a heading is picked, or by `sortBy` from the start. */
export function GroupUsageTable<Key extends string>({
  nameHeading,
  columns,
  rows,
  sortBy
}: {
  nameHeading: string
  columns: readonly GroupUsageColumn<Key>[]
  rows: readonly GroupUsageRow<Key>[]
  sortBy?: Key
}): React.JSX.Element {
  const intlLocale = useIntlLocale()
  const [sort, setSort] = useState<{ by: Key; up: boolean } | null>(
    sortBy === undefined ? null : { by: sortBy, up: false }
  )
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set())
  const toggle = (key: string): void => {
    const next = new Set(open)
    if (!next.delete(key)) {
      next.add(key)
    }
    setOpen(next)
  }
  // Without a number a row goes last either way: it is neither the least nor the most.
  const sorted = rows.toSorted((left, right) => {
    if (left.last || right.last) {
      return Number(left.last ?? false) - Number(right.last ?? false)
    }
    if (!sort) {
      return 0
    }
    const [a, b] = [left.cells[sort.by], right.cells[sort.by]]
    if (a === null || b === null) {
      return Number(a === null) - Number(b === null)
    }
    return sort.up ? a - b : b - a
  })
  const line = (row: GroupUsageRow<Key>, part: boolean): React.JSX.Element => (
    <tr className={cn('border-b border-border/40 last:border-b-0', part && 'bg-muted/30 text-xs')}>
      <NameCell row={row} part={part} open={open.has(row.key)} onToggle={() => toggle(row.key)} />
      {columns.map(({ key, kind }) => (
        <td
          key={key}
          className={cn(
            'px-1.5 py-2 text-right align-top whitespace-nowrap tabular-nums',
            sort?.by === key ? 'text-foreground' : 'text-muted-foreground'
          )}
        >
          {formatUsageCell(row.cells[key], kind, intlLocale)}
        </td>
      ))}
    </tr>
  )
  return (
    <div className="overflow-x-auto">
      <table className="min-w-full text-sm">
        <thead>
          <tr className="border-b border-border/60 text-xs text-muted-foreground">
            <th scope="col" className="px-1.5 py-2 text-left font-medium">
              {nameHeading}
            </th>
            {columns.map(({ key, label }) => {
              const active = sort?.by === key
              const Arrow = sort?.up ? ArrowUp : ArrowDown
              return (
                <th
                  key={key}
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
                    onClick={() => setSort({ by: key, up: active ? !sort.up : false })}
                  >
                    {active ? <Arrow className="size-3" aria-hidden /> : null}
                    {label}
                  </button>
                </th>
              )
            })}
          </tr>
        </thead>
        <tbody>
          {sorted.map((row) => (
            <Fragment key={row.key}>
              {line(row, false)}
              {open.has(row.key)
                ? row.parts?.map((part) => <Fragment key={part.key}>{line(part, true)}</Fragment>)
                : null}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  )
}
