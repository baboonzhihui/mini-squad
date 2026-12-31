import { memo, useEffect, useMemo } from 'react'
import type { RuntimeClientTarget } from '../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { useStructuredAgentSession } from '../native-chat/session/structured/use-structured-agent-session'
import { useStructuredAgentSessionOptionStamp } from '../native-chat/session/status/structured-agent-session-status-hooks'
import {
  createBotGroupJournalIndexer,
  type BotGroupLiveReader
} from '../../../../shared/bots/bot-group'
import { structuredAgentTurnAnchors } from '../../../../shared/native-chat/transcript/turns/native-chat-turn-membership'
import { botGroupTakesOverOf } from '../../../../shared/bots/bot-group-turn-takeovers'
import type { BotGroupReader } from './use-bot-group-readers'
import { useBotGroupSessionHistoryPaging } from './use-bot-group-session-history-paging'

export type BotGroupSession = ReturnType<typeof useStructuredAgentSession> & {
  groupTurnItems: BotGroupLiveReader
}

export const BotGroupSessionReader = memo(function BotGroupSessionReader({
  target,
  turn,
  visible,
  report
}: {
  /** The group's host, which runs its members' sessions. */
  target: RuntimeClientTarget
  turn: BotGroupReader
  visible: boolean
  report: (sessionId: string, session: BotGroupSession | null) => void
}): null {
  const hostOptionStamp = useStructuredAgentSessionOptionStamp(turn.sessionId, target)
  const controller = useStructuredAgentSession({
    sessionId: turn.sessionId,
    agent: turn.agent,
    target,
    isVisible: visible,
    queueFollowUps: true,
    hostOptionStamp
  })
  const turnAnchors = useMemo(
    () => structuredAgentTurnAnchors(controller.journalItems, controller.submissions),
    [controller.journalItems, controller.submissions]
  )
  const indexJournal = useMemo(() => createBotGroupJournalIndexer(), [])
  const takesOver = useMemo(() => botGroupTakesOverOf(turn.takeovers), [turn.takeovers])
  const journal = useMemo(
    () =>
      indexJournal(
        { items: controller.journalItems, submissions: controller.submissions },
        turn.operationIds,
        turnAnchors,
        takesOver
      ),
    [
      indexJournal,
      controller.journalItems,
      controller.submissions,
      turn.operationIds,
      turnAnchors,
      takesOver
    ]
  )
  useBotGroupSessionHistoryPaging({
    target,
    sessionId: turn.sessionId,
    operationIds: turn.operationIds,
    visible,
    epoch: controller.epoch,
    readCurrent: controller.readCurrent,
    hasOlder: controller.hasOlder,
    loadingOlder: controller.loadingOlder,
    olderHistoryGeneration: controller.olderHistoryGeneration,
    journal,
    oldestSequence: controller.journalItems[0]?.sequence ?? null,
    holdsQueuedMessage: controller.queuedMessages.holds,
    loadOlder: controller.loadOlder,
    retainHistory: controller.retainHistory,
    trimHistory: controller.trimHistory
  })
  const session = useMemo(() => ({ ...controller, groupTurnItems: journal }), [controller, journal])
  useEffect(() => {
    report(turn.sessionId, session)
  }, [turn.sessionId, report, session])
  useEffect(() => () => report(turn.sessionId, null), [turn.sessionId, report])
  return null
})
