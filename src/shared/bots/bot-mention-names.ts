import type { Bot } from '../bot-types'
import { SQUAD_ROLE_PRESETS } from './bot-template-catalog/squad'

export type MentionNamed = Pick<Bot, 'name'> & Partial<Pick<Bot, 'handle' | 'templateId'>>

/** What `@` can call a bot: its name, then the short handle its role goes by. */
export function botMentionNames(bot: MentionNamed): string[] {
  const handle =
    bot.handle ?? SQUAD_ROLE_PRESETS.find((preset) => preset.templateId === bot.templateId)?.handle
  return handle && handle !== bot.name ? [bot.name, handle] : [bot.name]
}
