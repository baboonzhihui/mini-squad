import { cutBotGroupThreadTitle } from '../../shared/bots/bot-group-schema'
import type { BotGroupMessage } from '../../shared/bots/bot-group'
import { botGroupMessageSummary } from './bot-group-attachments'
import type { BotGroupRuntime } from './bot-group-runtime'

/** A thread is named by its first post, cut to one line, unless its owner named it first. */
export function titleThread(
  groups: BotGroupRuntime,
  threadId: string,
  message: BotGroupMessage
): void {
  const group = groups.store.get(message.groupId)
  if (group.threads?.find((thread) => thread.id === threadId)?.title) {
    return
  }
  const title = cutBotGroupThreadTitle(botGroupMessageSummary(message))
  const titled = {
    ...group,
    threads: group.threads?.map((thread) =>
      thread.id === threadId ? { ...thread, title } : thread
    )
  }
  groups.store.put(titled)
  groups.named(titled)
}
