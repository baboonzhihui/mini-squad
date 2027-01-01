// The side of the room each bot turn sits on, for desktop and mobile. The owner's messages sit on the
// right, so the first bot after one starts on the left and later bots alternate.
import type * as React from 'react'
import type { AgentJournalRenderItem } from '../agent-session/journal/agent-session-journal-types'
import { canHideQuietBotGroupMessage, isQuietBotGroupWake } from './bot-group-quiet-wake'
import type { BotGroupRoomRow } from './bot-group-room-order'

export type BotGroupTurnSide = 'left' | 'right'
export type BotGroupTurnSides = ReadonlyMap<string, BotGroupTurnSide>

type RoomSessions = ReadonlyMap<
  string,
  {
    groupTurnItems: (
      operationId: string,
      workerDispatchIds?: string[]
    ) => readonly AgentJournalRenderItem[]
  }
>

const NONE: BotGroupTurnSides = new Map()

function drawsNothing(
  row: BotGroupRoomRow,
  turn: BotGroupRoomRow['turns'][number],
  sessions: RoomSessions
): boolean {
  if (!row.detached && !canHideQuietBotGroupMessage(row)) {
    return false
  }
  const items =
    turn.frozenItems ??
    sessions.get(turn.sessionId)?.groupTurnItems(turn.operationId, turn.workerDispatchIds) ??
    []
  return isQuietBotGroupWake(turn, items, row.detached)
}

/** `kept` are sides already drawn above the first loaded owner message, which earlier rows must not flip. */
function turnSides(
  rows: readonly BotGroupRoomRow[],
  sessions: RoomSessions,
  kept: BotGroupTurnSides
): { sides: BotGroupTurnSides; leading: ReadonlyMap<string, BotGroupTurnSide> } {
  const sides = new Map<string, BotGroupTurnSide>()
  const leading = new Map<string, BotGroupTurnSide>()
  let afterOwner = false
  let request: string | undefined
  let lastBotId: string | null = null
  let side: BotGroupTurnSide = 'left'
  for (const row of rows) {
    if (row.author.kind === 'owner') {
      afterOwner = true
      lastBotId = null
    } else if (!afterOwner && row.rootRequestId && row.rootRequestId !== request) {
      // Each request leading the page has an owner message of its own that isn't loaded yet.
      request = row.rootRequestId
      lastBotId = null
    }
    for (const turn of row.turns) {
      if (drawsNothing(row, turn, sessions)) {
        continue
      }
      if (lastBotId === null) {
        side = 'left'
      } else if (turn.botId !== lastBotId) {
        side = side === 'left' ? 'right' : 'left'
      }
      side = kept.get(turn.operationId) ?? side
      sides.set(turn.operationId, side)
      if (!afterOwner) {
        leading.set(turn.operationId, side)
      }
      lastBotId = turn.botId
    }
  }
  return { sides, leading }
}

/** Built with the caller's own React: desktop and the phone bundle each resolve a different copy. */
export function createBotGroupTurnSidesHook({
  useMemo,
  useState
}: Pick<typeof React, 'useMemo' | 'useState'>) {
  return useBotGroupTurnSides

  function useBotGroupTurnSides(
    rows: readonly BotGroupRoomRow[],
    sessions: RoomSessions
  ): BotGroupTurnSides {
    const [kept, setKept] = useState(NONE)
    const { sides, leading } = useMemo(
      () => turnSides(rows, sessions, kept),
      [rows, sessions, kept]
    )
    if ([...leading.keys()].some((id) => !kept.has(id))) {
      setKept(new Map([...kept, ...leading]))
    }
    return sides
  }
}
