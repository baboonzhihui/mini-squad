// `/compact` to the manager: its engine session shrinks, and the page's conversation stays whole.
import { randomUUID } from 'node:crypto'
import type { Bot } from '../../shared/bot-types'
import type {
  SquadManagerHistoryMessage,
  SquadManagerStreamFrame
} from '../../shared/bots/squad-manager'
import type { StructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-host'
import { sendSquadManagerCompaction } from './squad-manager-commands'
import type { SquadManagerHistoryStore } from './squad-manager-history'
import { runSquadManagerTurn, type SquadManagerTurnChats } from './squad-manager-stream'

export async function compactSquadManagerSession(input: {
  host: StructuredAgentSessionHost
  chats: SquadManagerTurnChats
  bot: Bot
  /** Null while its engine has heard nothing, so there is nothing to shrink. */
  sessionId: string | null
  text: string
  instructions: string
  history: SquadManagerHistoryStore
  emit: (frame: SquadManagerStreamFrame) => void
  signal: AbortSignal
}): Promise<void> {
  const { host, chats, bot, sessionId, text, instructions, history, emit, signal } = input
  const askedAt = Date.now()
  if (sessionId !== null) {
    emit({ type: 'start', sessionId, agent: bot.agent })
    emit({ type: 'progress', text: '正在压缩对话…' })
    const result = await runSquadManagerTurn({
      host,
      chats,
      bot,
      sessionId,
      turnText: text,
      deliver: () => sendSquadManagerCompaction(host, sessionId, instructions),
      emit,
      signal
    })
    if (!result.ok) {
      emit(
        result.frame.type === 'error' && result.frame.code !== 'cancelled'
          ? { ...result.frame, message: `没有压缩成功：${result.frame.message}` }
          : result.frame
      )
      return
    }
  }
  const message: SquadManagerHistoryMessage = {
    id: randomUUID(),
    role: 'assistant',
    text:
      sessionId === null
        ? '现在的引擎还没聊过，没有要压缩的内容。'
        : '对话已压缩，前面聊的已整理成摘要，可以接着聊。',
    createdAt: Date.now(),
    agent: bot.agent,
    ...(sessionId === null ? {} : { sessionId }),
    command: 'compact'
  }
  await history.appendMany([
    { id: randomUUID(), role: 'user', text, createdAt: askedAt, command: 'compact' },
    message
  ])
  emit({ type: 'done', sessionId: sessionId ?? '', agent: bot.agent, message })
}
