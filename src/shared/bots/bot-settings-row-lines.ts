// The line under a bot's Memory upkeep setting, for the desktop and the phone.
import { localDayOf } from './bot-local-day'
import type { BotTidyUp } from './bot-tidy-up'

type Translate = (key: string, fallback: string, values?: Record<string, unknown>) => string

/** The platform's translate and date format. */
export type BotSettingsLineWords = {
  t: Translate
  format: (at: number, options: Intl.DateTimeFormatOptions) => string
}

const DATE = { month: 'short', day: 'numeric' } as const

/** "today", "yesterday", then "Oct 29". */
function tidiedWhen(at: number, now: number, { t, format }: BotSettingsLineWords): string {
  const day = localDayOf(at, now)
  return day === 'today'
    ? t('bots.settingsPage.today', 'today')
    : day === 'yesterday'
      ? t('bots.settingsPage.yesterday', 'yesterday')
      : format(at, DATE)
}

/** "Each night after 3 AM · last tidied today"; `tidyEvery` is the platform's: only the desktop says it waits for its computer. */
export function botTidyUpLine(
  setting: BotTidyUp,
  lastTidiedAt: number | undefined,
  words: BotSettingsLineWords & { tidyEvery: (every: BotTidyUp['every']) => string },
  now = Date.now()
): string {
  const { t } = words
  if (!setting.on) {
    return t('bots.settingsPage.off', 'Off')
  }
  const every = words.tidyEvery(setting.every)
  return lastTidiedAt
    ? `${every} · ${t('bots.settingsPage.lastTidied', 'last tidied {{when}}', {
        when: tidiedWhen(lastTidiedAt, now, words)
      })}`
    : every
}
