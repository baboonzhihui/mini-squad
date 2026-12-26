import { useEffect, useMemo, useState } from 'react'
import type { BotGroup, BotGroupMessage, BotGroupTurn } from '../../../src/shared/bots/bot-group'
import { LOCAL_EXECUTION_HOST_ID } from '../../../src/shared/execution-host/execution-host'
import { chatPaneKey } from '../../../src/shared/agent-session/view/structured-agent-session-projection'
import { useTransientToast } from '../components/feedback/TransientToast'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { openMobileStructuredSession } from '../session/native-chat/agent-session/open-mobile-structured-session'
import { botCardChatOpener } from '../session/native-chat/transcript/bot-cards/mobile-bot-card-chat-open'
import { useOpenMobileSession } from '../session/use-open-mobile-session'
import type { RpcClient } from '../transport/rpc/rpc-client-contract'
import { botFailureMessage } from './bot-failure-message'
import { groupNewThread, groupResumeCircuitBreaker, groupStop } from './bot-group-operations'
import type { BotGroupRoomPlace } from './bot-group-room-host'
import type { PhoneBot } from './host-bots-operations'
import { botHomeWorktreeId } from './host-bots-read'
import { useOpenBotHome } from './use-open-bot-home'

export type BotGroupMemberChatAction = {
  onPress: () => void
  opensHome: boolean
}

export function useMobileBotGroupRoomActions({
  client,
  place,
  threadId,
  group,
  bots,
  openRoom,
  refreshTranscript,
  setError
}: {
  client: RpcClient
  place: BotGroupRoomPlace
  threadId: string | undefined
  group: BotGroup | undefined
  bots: readonly PhoneBot[]
  openRoom: (nextThreadId: string) => void
  refreshTranscript: () => void
  setError: (message: string | null) => void
}) {
  const { groupId, pairedHostId: hostId, executionHost } = place
  const t = useMobileTranslation()
  const [startingThread, setStartingThread] = useState(false)
  const { message: toastMessage, action: toastAction, showToast } = useTransientToast()
  const openMobileSession = useOpenMobileSession()
  const openBotHome = useOpenBotHome()
  const memberChatOpener = useMemo(
    () =>
      botCardChatOpener({
        ready: async (bot, chatId, current) =>
          openMobileStructuredSession({
            client,
            current,
            source: {
              kind: 'history',
              structuredSession: { sessionId: chatId, workspaceId: botHomeWorktreeId(bot) }
            }
          }),
        show: (bot, chatId, opened) =>
          openMobileSession({
            hostId,
            executionHost,
            worktreeId: opened.worktreeId,
            paneKey: chatPaneKey(chatId),
            name: bot.name
          }),
        home: (bot, current) =>
          openBotHome(
            { pairedHostId: hostId, executionHost: executionHost ?? LOCAL_EXECUTION_HOST_ID },
            bot,
            { current }
          )
      }),
    [client, hostId, executionHost, openMobileSession, openBotHome]
  )
  useEffect(() => memberChatOpener.cancel, [memberChatOpener])

  const stop = async (botId?: string) => {
    try {
      const result = groupStop.interpret(
        await groupStop.request(client, { groupId, botId, threadId })
      )
      const refused = result.results.find((entry) => !entry.ok)
      if (refused) {
        setError(
          refused.refusal?.message ??
            t('bots.groups.stopCouldNotBeConfirmed', 'Stop could not be confirmed.')
        )
      }
    } catch (err) {
      setError(botFailureMessage(err) ?? String(err))
    }
  }

  const startThread = async () => {
    if (startingThread) {
      return
    }
    setStartingThread(true)
    try {
      const result = groupNewThread.interpret(await groupNewThread.request(client, { groupId }))
      openRoom(result.threadId)
    } catch (err) {
      setError(botFailureMessage(err) ?? String(err))
    } finally {
      setStartingThread(false)
    }
  }

  const resumeCircuitBreaker = async (message: BotGroupMessage) => {
    if (!group) {
      return
    }
    try {
      const { woken } = groupResumeCircuitBreaker.interpret(
        await groupResumeCircuitBreaker.request(client, {
          groupId: group.id,
          rootRequestId: message.rootRequestId ?? message.id,
          pausedMessageId: message.id
        })
      )
      setError(null)
      if (woken?.length) {
        showToast(
          t('bots.groups.resumedWithMembers', 'Resumed, handed over to {{names}}', {
            names: woken.join(t('bots.groups.memberSeparator', ', '))
          })
        )
      } else {
        showToast(
          t(
            'bots.groups.circuitBreakerReleased',
            'Auto-handoff limit cleared. Reply or @mention a member to continue.'
          )
        )
      }
      refreshTranscript()
    } catch (err) {
      setError(botFailureMessage(err) ?? String(err))
      throw err
    }
  }

  const memberChatForTurn = (
    turn: Pick<BotGroupTurn, 'botId' | 'sessionId' | 'revoked'>
  ): BotGroupMemberChatAction | undefined => {
    const bot = bots.find((candidate) => candidate.id === turn.botId)
    if (!bot) {
      return undefined
    }
    const member = group?.members.find((entry) => entry.botId === turn.botId)
    // A bot moved to another agent is still a member, on a newer chat than an older turn names.
    const sessionId = member && turn.revoked ? member.sessionId : turn.sessionId
    return member
      ? { onPress: () => memberChatOpener.open(bot, sessionId), opensHome: false }
      : { onPress: () => memberChatOpener.home(bot), opensHome: true }
  }

  return {
    startingThread,
    toastMessage,
    toastAction,
    stop,
    startThread,
    resumeCircuitBreaker,
    memberChatForTurn
  }
}
