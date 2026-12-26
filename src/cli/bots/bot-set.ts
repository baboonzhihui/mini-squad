import type { Bot } from '../../shared/bot-types'
import { getRequiredStringFlag } from '../arguments/flags'
import { applyBotAgentSetupEdit, getBotAgentSetupEdit } from '../automations/automation-bot-create'
import type { CommandHandler } from '../dispatch/dispatch'
import { printResult } from '../output/command-result-output'
import { RuntimeClientError } from '../runtime/connection/types'
import { callBots, findBot } from './bot'

export const BOT_SET_HANDLERS: Record<string, CommandHandler> = {
  'bot set': async ({ flags, client, json }) => {
    const selector = getRequiredStringFlag(flags, 'bot')
    const edit = getBotAgentSetupEdit(flags)
    if (edit?.kind !== 'set') {
      throw new RuntimeClientError('invalid_argument', 'Pass --agent, --model, --effort or a mix.')
    }

    const bot = await findBot(client, selector)
    const setup = applyBotAgentSetupEdit(bot, edit)
    const launch = setup?.launch
    const moved = setup?.agent !== bot.agent
    if (
      (!launch && !moved) ||
      (flags.has('model') && launch?.model !== flags.get('model')) ||
      (flags.has('effort') && launch?.options?.effort !== flags.get('effort'))
    ) {
      throw new RuntimeClientError('invalid_argument', 'Invalid launch choice')
    }

    const result = await callBots<{ bot: Bot }>(client, 'bots.update', {
      botId: bot.id,
      updates: moved ? { agent: setup?.agent, launch: launch ?? null } : { launch }
    })
    printResult(result, json, ({ bot: updated }) => {
      const model = updated.launch?.model ?? 'the default model'
      const effort = updated.launch?.options?.effort
      const effortNote = effort ? ` (effort ${effort})` : ''
      if (moved) {
        return `${updated.name} now runs on ${updated.agent}, with ${model}${effortNote}. Its groups move with it; one still at work moves after its reply.`
      }
      return `Updated ${updated.name} to use ${model}${effortNote}. On hosts that sync bot settings to open chats, chats using its defaults switch on their next turn.`
    })
  }
}
