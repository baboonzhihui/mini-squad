import { botAgentLabel } from '@/components/bots/bot-presentation'
import type { Translate } from '@/i18n/use-translate'
import { isBotAgent } from '../../../../../shared/bot-types'
import type { BotUsageGap, BotUsageMiss } from '../../../../../shared/bots/bot-group-usage'
import { formatNativeChatDuration } from '../../../../../shared/native-chat/transcript/turns/native-chat-duration'
import { formatTokens } from '../usage-formatters'

/** Said for a number that isn't there, which is not a zero. */
export const NO_NUMBER = '—'

export type UsageCellKind = 'tokens' | 'count' | 'share' | 'duration' | 'time'

export function formatUsageCell(
  value: number | null,
  kind: UsageCellKind,
  intlLocale: string
): string {
  if (value === null) {
    return NO_NUMBER
  }
  switch (kind) {
    case 'tokens':
      return formatTokens(value, intlLocale)
    case 'count':
      return value.toLocaleString(intlLocale)
    case 'share':
      return value.toLocaleString(intlLocale, { style: 'percent', maximumFractionDigits: 1 })
    case 'duration':
      return formatNativeChatDuration(value / 1_000)
    case 'time':
      return new Date(value).toLocaleString(intlLocale, { dateStyle: 'short', timeStyle: 'short' })
  }
}

export function cacheMissReasonText(
  { reason, previousModel, model }: BotUsageMiss,
  t: Translate
): string {
  switch (reason) {
    case 'model-changed':
      return t('stats.groupUsage.missModel', 'Model changed: {{from}} → {{to}}', {
        from: previousModel ?? NO_NUMBER,
        to: model ?? NO_NUMBER
      })
    case 'idle':
      return t('stats.groupUsage.missIdle', 'Too long since the call before it')
    case 'context-cut':
      return t('stats.groupUsage.missCut', 'The conversation was summed up or shortened')
    case 'unknown':
      return t('stats.groupUsage.missUnknown', 'Reason unknown')
  }
}

/** Why some chats are missing from the numbers. */
export function groupUsageGapText({ agent, reason, chats }: BotUsageGap, t: Translate): string {
  const values = { agent: isBotAgent(agent) ? botAgentLabel(agent) : agent, chats }
  switch (reason) {
    case 'unsupported':
      return t(
        'stats.groupUsage.gapUnsupported',
        '{{agent}} keeps no token counts (chats: {{chats}})',
        values
      )
    case 'not-found':
      return t(
        'stats.groupUsage.gapNotFound',
        "{{agent}}'s records are gone (chats: {{chats}})",
        values
      )
    case 'unreadable':
      return t(
        'stats.groupUsage.gapUnreadable',
        "{{agent}}'s records couldn't be read (chats: {{chats}})",
        values
      )
  }
}
