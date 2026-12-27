import { useIntlLocale, useTranslate } from '@/i18n/use-translate'
import type { BotUsageTokens } from '../../../../../shared/bots/bot-group-usage'
import { formatTokens } from '../usage-formatters'
import { NO_NUMBER } from './group-usage-words'

/** What the input was made of. */
export function GroupUsageInputBar({ tokens }: { tokens: BotUsageTokens }): React.JSX.Element {
  const t = useTranslate()
  const intlLocale = useIntlLocale()
  const parts = [
    {
      key: 'read',
      label: t('stats.groupUsage.cacheRead', 'Cache reads'),
      value: tokens.cacheReadTokens,
      color: 'bg-muted-foreground/45'
    },
    {
      key: 'write',
      label: t('stats.groupUsage.cacheWrite', 'Cache writes'),
      value: tokens.cacheWriteTokens,
      color: 'bg-muted-foreground'
    },
    {
      key: 'fresh',
      label: t('stats.groupUsage.fresh', 'Fresh input'),
      value: tokens.freshInputTokens,
      color: 'bg-foreground'
    }
  ]
  return (
    <section className="rounded-lg border border-border/60 bg-card/40 p-4">
      <h4 className="text-sm font-semibold text-foreground">
        {t('stats.groupUsage.inputMix', 'Input')}
      </h4>
      {tokens.inputTokens > 0 ? (
        <div
          aria-hidden
          className="mt-3 flex h-3 overflow-hidden rounded-full border border-border/60 bg-muted"
        >
          {parts.map(({ key, value, color }) =>
            value ? (
              <div
                key={key}
                className={color}
                style={{ width: `${(value / tokens.inputTokens) * 100}%` }}
              />
            ) : null
          )}
        </div>
      ) : null}
      <dl className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-xs">
        {parts.map(({ key, label, value, color }) => (
          <div key={key} className="flex items-center gap-1.5">
            <span aria-hidden className={`size-2 rounded-full ${color}`} />
            <dt className="text-muted-foreground">{label}</dt>
            <dd className="text-foreground tabular-nums">
              {value === null ? NO_NUMBER : formatTokens(value, intlLocale)}
            </dd>
          </div>
        ))}
      </dl>
    </section>
  )
}
