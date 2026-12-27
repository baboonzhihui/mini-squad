import { botAgentLabel } from '@/components/bots/bot-presentation'
import type { Translate } from '@/i18n/use-translate'
import { isBotAgent } from '../../../../../shared/bot-types'
import type { BotUsageGap } from '../../../../../shared/bots/bot-group-usage'

/** Said for a number that isn't there, which is not a zero. */
export const NO_NUMBER = '—'

export function formatCacheShare(share: number | null, intlLocale: string): string {
  return share === null
    ? NO_NUMBER
    : share.toLocaleString(intlLocale, { style: 'percent', maximumFractionDigits: 1 })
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
