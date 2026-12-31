import type { Translate } from '@/i18n/use-translate'
import type {
  BotUsageMember,
  BotUsageMissTotal,
  BotUsageTokens
} from '../../../../../shared/bots/bot-group-usage'
import type { GroupUsageColumn } from './GroupUsageTable'

export type SpentKey = 'uncached' | 'output' | 'calls' | 'misses' | 'missTokens' | 'duration'

/** What was spent, for a table's columns; the cache share is kept to the cache details. */
export function spentColumns(
  t: Translate,
  last: 'missTokens' | 'duration'
): GroupUsageColumn<SpentKey>[] {
  return [
    { key: 'uncached', label: t('stats.groupUsage.uncached', 'Uncached input'), kind: 'tokens' },
    { key: 'output', label: t('stats.groupUsage.output', 'Output'), kind: 'tokens' },
    { key: 'calls', label: t('stats.groupUsage.calls', 'Model calls'), kind: 'count' },
    { key: 'misses', label: t('stats.groupUsage.misses', 'Cache misses'), kind: 'count' },
    last === 'duration'
      ? { key: last, label: t('stats.groupUsage.duration', 'Time worked'), kind: 'duration' }
      : { key: last, label: t('stats.groupUsage.sentAgain', 'Sent again'), kind: 'tokens' }
  ]
}

export function spentCells(
  tokens: BotUsageTokens | null,
  misses: BotUsageMissTotal | null,
  durationMs: number | null = null
): Record<SpentKey, number | null> {
  return {
    uncached: tokens?.uncachedInputTokens ?? null,
    output: tokens?.outputTokens ?? null,
    calls: tokens?.calls ?? null,
    misses: misses?.calls ?? null,
    missTokens: misses?.uncachedInputTokens ?? null,
    duration: durationMs
  }
}

export function memberName(
  { name, former }: Pick<BotUsageMember, 'name' | 'former'>,
  t: Translate
): string {
  return (
    (name ?? t('stats.groupUsage.goneBot', 'Deleted bot')) +
    (former && name ? ` ${t('stats.groupUsage.left', '(left)')}` : '')
  )
}

export const memberKey = ({ botId }: Pick<BotUsageMember, 'botId'>): string => botId ?? 'unnamed'
