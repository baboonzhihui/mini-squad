import { useMemo } from 'react'
import type { Bot } from '../../../../shared/bot-types'
import type { BotGroup, BotGroupMessage, BotGroupTurn } from '../../../../shared/bots/bot-group'
import {
  botGroupTakeoverOperations,
  type BotGroupTakeoverOperations
} from '../../../../shared/bots/bot-group-turn-takeovers'

export type BotGroupReader = Pick<BotGroupTurn, 'sessionId' | 'agent'> & {
  operationIds: readonly string[]
  /** Which of the room's posts took over a turn they joined. */
  takeovers?: BotGroupTakeoverOperations
}

/** One reader per member session, with the room operations it ran. */
export function useBotGroupReaders(
  group: Pick<BotGroup, 'hostId' | 'members'> | null | undefined,
  bots: readonly Bot[],
  messages: readonly BotGroupMessage[]
): BotGroupReader[] {
  return useMemo(() => {
    if (!group) {
      return []
    }
    const bySession = new Map<
      string,
      Pick<BotGroupTurn, 'sessionId' | 'agent'> & { operationIds: string[] }
    >()
    for (const member of group.members) {
      const bot = bots.find((bot) => bot.id === member.botId && bot.hostId === group.hostId)
      if (bot) {
        bySession.set(member.sessionId, {
          sessionId: member.sessionId,
          agent: bot.agent,
          operationIds: []
        })
      }
    }
    for (const message of messages) {
      for (const turn of message.turns) {
        if (!turn.revoked && !turn.frozenItems && turn.error === undefined) {
          const operationIds = bySession.get(turn.sessionId)?.operationIds ?? []
          operationIds.push(turn.operationId)
          bySession.set(turn.sessionId, {
            sessionId: turn.sessionId,
            agent: turn.agent,
            operationIds
          })
        }
      }
    }
    const takeovers = botGroupTakeoverOperations(messages)
    return [...bySession.values()].map((reader) => ({ ...reader, takeovers }))
  }, [group, bots, messages])
}
