// A model or option picked in one of a bot's own conversations belongs to that bot, not to the owner's chats.
import { botLaunchWithPicks } from '../../shared/bots/bot-launch'
import type { NativeChatSessionOptionSettingsMutation } from '../../shared/native-chat/input/native-chat-session-options'
import { isBotGroupMemberSession } from '../../shared/bots/bot-group'
import { getStructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-registry'
import { botHomeRootOf } from './bot-home-chat-name'
import type { BotController } from './bot-controller'
import { botOfSession } from './bot-session-tabs'

type SessionLookup = Parameters<typeof botOfSession>[2]

/**
 * Keeps picks made in a bot's conversation (its Chat, a look-around, an automation run; never a
 * group's) as that bot's model and options, so they never become the owner's default for every new chat. True when
 * the picks belonged to a bot, whether or not its launch changed; false leaves them to the owner's
 * chat defaults.
 */
export async function keepSessionPicksOnBot(
  bots: Pick<BotController, 'enabled' | 'list' | 'update'>,
  mutation: NativeChatSessionOptionSettingsMutation,
  host?: SessionLookup
): Promise<boolean> {
  if (mutation.type !== 'apply-picks' || !mutation.sessionId || !bots.enabled()) {
    return false
  }
  const bot = botOfSession(bots, mutation.sessionId, host)
  if (!bot) {
    return false
  }
  // The group's input box picks for that group's conversation alone; the bot's own is set in its page.
  if (isGroupConversation(mutation.sessionId)) {
    return true
  }
  // A conversation in the bot's home on another agent still is not the owner's chat to remember.
  if (bot.agent !== mutation.agent) {
    return true
  }
  if (sameLaunch(botLaunchWithPicks(bot.agent, bot.launch, mutation.picks), bot.launch)) {
    return true
  }
  await bots
    .update(bot.id, (current) =>
      current.agent === mutation.agent
        ? { launch: botLaunchWithPicks(current.agent, current.launch, mutation.picks) ?? null }
        : {}
    )
    .catch((error: unknown) => {
      console.warn("[bots] could not keep a chat's model pick on its bot", error)
    })
  return true
}

/** A group member's chat, or the one a /clear moved it on to. */
function isGroupConversation(sessionId: string): boolean {
  const host = getStructuredAgentSessionHost()
  return (
    isBotGroupMemberSession(sessionId) ||
    (host !== null && isBotGroupMemberSession(botHomeRootOf(host)(sessionId)))
  )
}

function sameLaunch(a: unknown, b: unknown): boolean {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
}
