import type { BotGroupTurn } from './bot-group-schema'

/** The names of the members a turn handed off to: by `@Name` in its reply, else by a peer request. */
export function botGroupHandoffRecipients(
  turn: Pick<BotGroupTurn, 'handedOff' | 'mailed'>,
  bots: readonly { id: string; name: string }[]
): string[] {
  const ids = turn.handedOff?.length ? turn.handedOff : (turn.mailed ?? [])
  return ids.flatMap((id) => bots.find((bot) => bot.id === id)?.name ?? [])
}
