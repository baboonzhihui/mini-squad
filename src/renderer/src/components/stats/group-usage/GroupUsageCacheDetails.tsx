import { ChevronRight } from 'lucide-react'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible'
import { useTranslate } from '@/i18n/use-translate'
import type { BotUsageTokens } from '../../../../../shared/bots/bot-group-usage'
import { GroupUsageInputBar } from './GroupUsageInputBar'
import { GroupUsageTable } from './GroupUsageTable'

/** What the input was made of, folded away: its cache share says little on its own. */
export function GroupUsageCacheDetails({
  tokens,
  nameHeading,
  rows
}: {
  tokens: BotUsageTokens
  nameHeading: string
  rows: readonly { key: string; name: string; tokens: BotUsageTokens | null }[]
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <div className="rounded-lg border border-border/60 bg-card/40 px-4 py-2">
      <Collapsible>
        <CollapsibleTrigger variant="row">
          <span className="font-semibold">
            {t('stats.groupUsage.cacheDetails', 'Cache details')}
          </span>
          <ChevronRight
            aria-hidden
            className="size-3.5 shrink-0 text-muted-foreground group-data-[state=open]:rotate-90"
          />
        </CollapsibleTrigger>
        <CollapsibleContent>
          <div className="space-y-3 pt-1 pb-2">
            <GroupUsageInputBar tokens={tokens} />
            <GroupUsageTable
              nameHeading={nameHeading}
              columns={[
                { key: 'input', label: t('stats.groupUsage.input', 'Total input'), kind: 'tokens' },
                {
                  key: 'read',
                  label: t('stats.groupUsage.cacheRead', 'Cache reads'),
                  kind: 'tokens'
                },
                {
                  key: 'write',
                  label: t('stats.groupUsage.cacheWrite', 'Cache writes'),
                  kind: 'tokens'
                },
                { key: 'fresh', label: t('stats.groupUsage.fresh', 'Fresh input'), kind: 'tokens' },
                {
                  key: 'share',
                  label: t('stats.groupUsage.cacheShare', 'Read from cache'),
                  kind: 'share'
                }
              ]}
              sortBy="input"
              rows={rows.map(({ key, name, tokens: used }) => ({
                key,
                name,
                cells: {
                  input: used?.inputTokens ?? null,
                  read: used?.cacheReadTokens ?? null,
                  write: used?.cacheWriteTokens ?? null,
                  fresh: used?.freshInputTokens ?? null,
                  share: used?.cacheReadShare ?? null
                }
              }))}
            />
            <p className="text-xs text-muted-foreground">
              {t(
                'stats.groupUsage.cacheShareAbout',
                'Read from cache is cache reads over total input. It rises as a conversation gets longer, so don’t compare by it alone.'
              )}
            </p>
          </div>
        </CollapsibleContent>
      </Collapsible>
    </div>
  )
}
