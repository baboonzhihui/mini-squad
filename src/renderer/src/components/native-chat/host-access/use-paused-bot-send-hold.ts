import { useTranslate } from '@/i18n/use-translate'
import { useBotOwnChats } from '@/lib/bot-own-work'
import { chatPaneKey } from '../../../../../shared/agent-session/view/chat-pane-address'
import { useBotForChat, type BotChatHome } from '../../bots/bot-workspace'

/** Why Send waits in a paused bot's own chat, whose host refuses it. Only its Home and side chats
 *  listed as its own: workers running in its home keep going. */
export function usePausedBotSendHold(home: BotChatHome | null, sessionId: string): string | null {
  const t = useTranslate()
  const bot = useBotForChat(home)
  const paused = bot?.paused ? bot : null
  const sideChats = useBotOwnChats(paused)
  return paused &&
    (paused.chatSessionId === sessionId ||
      sideChats?.some((chat) => chat.paneKey === chatPaneKey(sessionId)))
    ? t('components.native-chat.writeNotice.botPaused', 'This bot is paused.')
    : null
}
