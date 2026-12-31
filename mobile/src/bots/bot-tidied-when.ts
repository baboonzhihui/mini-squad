import { localDayOf } from '../../../src/shared/bots/bot-local-day'
import type { Translate } from '../i18n/mobile-i18n'

/** "4:12 PM" today, "yesterday 4:12 PM", then "Oct 29". */
export function tidiedWhen(at: number, t: Translate, intlLocale: string, now = Date.now()): string {
  const day = localDayOf(at, now)
  if (day === 'earlier') {
    return new Intl.DateTimeFormat(intlLocale, { month: 'short', day: 'numeric' }).format(at)
  }
  const time = new Intl.DateTimeFormat(intlLocale, {
    hour: 'numeric',
    minute: '2-digit'
  }).format(at)
  return day === 'today' ? time : t('bots.upNext.yesterdayAt', 'yesterday {{time}}', { time })
}
