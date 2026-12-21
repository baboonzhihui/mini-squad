import type { RefObject } from 'react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import type { ExecutionHostId } from '../../../../shared/execution-host/execution-host'
import type { BotGroupMessage } from '../../../../shared/bots/bot-group'
import type { BotGroupRoomRow } from '../../../../shared/bots/bot-group-room-order'
import type { NativeChatMessage } from '../../../../shared/native-chat/native-chat-types'
import { NativeChatTranscriptColumn } from '../native-chat/NativeChatTranscriptColumn'
import { BOT_GROUP_TRANSCRIPT_COLUMN_CLASS } from '../native-chat/appearance/native-chat-appearance-style'
import { MessageRow } from '../native-chat/messages/rows/NativeChatMessageRow'
import type { useBotTranscriptFollow } from './use-bot-transcript-follow'
import { botGroupPeerLine } from '../../../../shared/bots/bot-group-peer-line'
import { BotGroupPeerRequestLine } from './BotGroupPeerRequestLine'
import { BotGroupRemoteAsk } from './BotGroupRemoteAsk'
import type { BotGroupSession } from './BotGroupSessionReader'
import { BotGroupTranscriptOwner, type GroupFileContext } from './BotGroupTranscriptOwner'
import { BotGroupTurn } from './BotGroupTurn'
import type { BotGroupTranscriptRows } from './bot-group-transcript-rows'
import type { BotGroupRoomLinks } from './use-bot-group-room-links'

type BotGroupTranscriptContentProps = {
  roomContext: GroupFileContext | null
  tabId: string
  isVisible: boolean
  contentRef: RefObject<HTMLDivElement | null>
  hasEarlier: boolean
  loadEarlier: () => void
  isLoaded: boolean
  hostId: ExecutionHostId | undefined
  groupId: string | undefined
  groupName: string | undefined
  threadId: string | undefined
  messages: readonly BotGroupRoomRow[]
  ownerRows: ReadonlyMap<string, NativeChatMessage>
  fileContexts: ReadonlyMap<string, GroupFileContext>
  roomLinks: BotGroupRoomLinks
  roomRows: BotGroupTranscriptRows
  sessions: ReadonlyMap<string, BotGroupSession>
  onScrollMessageToTop: ReturnType<typeof useBotTranscriptFollow>['scrollMessageToTop']
  onResumeCircuitBreaker: (message: BotGroupMessage) => Promise<void>
  onStop: (botId?: string) => void
  onReply: (botId: string) => void
}

function buildTurnSides(
  messages: readonly BotGroupRoomRow[]
): ReadonlyMap<string, 'left' | 'right'> {
  const sides = new Map<string, 'left' | 'right'>()
  let lastBotId: string | null = null
  let currentSide: 'left' | 'right' = 'left'
  for (const message of messages) {
    for (const turn of message.turns) {
      if (lastBotId === null) {
        currentSide = 'right'
      } else if (turn.botId !== lastBotId) {
        currentSide = currentSide === 'right' ? 'left' : 'right'
      }
      sides.set(turn.operationId, currentSide)
      lastBotId = turn.botId
    }
  }
  return sides
}

export function BotGroupTranscriptContent({
  roomContext,
  tabId,
  isVisible,
  contentRef,
  hasEarlier,
  loadEarlier,
  isLoaded,
  hostId,
  groupId,
  groupName,
  threadId,
  messages,
  ownerRows,
  fileContexts,
  roomLinks,
  roomRows,
  sessions,
  onScrollMessageToTop,
  onResumeCircuitBreaker,
  onStop,
  onReply
}: BotGroupTranscriptContentProps): React.JSX.Element {
  const t = useTranslate()
  const turnSides = buildTurnSides(messages)
  return (
    <BotGroupTranscriptOwner
      context={roomContext}
      sessionId={null}
      tabId={tabId}
      isVisible={isVisible}
    >
      <NativeChatTranscriptColumn ref={contentRef} className={BOT_GROUP_TRANSCRIPT_COLUMN_CLASS}>
        {hasEarlier ? (
          <Button variant="ghost" size="sm" onClick={loadEarlier}>
            {t('bots.groups.loadEarlierMessages', 'Load earlier messages')}
          </Button>
        ) : null}
        {!isLoaded ? (
          <p className="text-sm text-chat-foreground-faint">
            {t('bots.groups.loadingGroup', 'Loading group…')}
          </p>
        ) : messages.length === 0 ? (
          <div className="py-12 text-center">
            <h2 className="text-sm font-medium text-chat-foreground">{groupName}</h2>
            <p className="mt-2 text-sm text-chat-foreground-faint">
              {t(
                'bots.groups.startAConversationWithThisGroupMentionBots',
                'Start a conversation with this group. Mention bots with @Name or @everyone.'
              )}
            </p>
          </div>
        ) : (
          messages.map((message) => {
            const showPeerBanner =
              !message.detached &&
              !ownerRows.has(message.id) &&
              botGroupPeerLine(message).kind === 'paused'
            return (
              <div key={message.id} className="space-y-4 empty:hidden">
                {message.detached ? null : ownerRows.has(message.id) ? (
                  <MessageRow
                    message={ownerRows.get(message.id)!}
                    expandSignal={false}
                    structuredAttachments
                    runtimeContext={roomContext?.runtimeContext ?? null}
                    onScrollMessageToTop={onScrollMessageToTop}
                  />
                ) : showPeerBanner ? (
                  <BotGroupPeerRequestLine
                    message={message}
                    onResumeCircuitBreaker={onResumeCircuitBreaker}
                  />
                ) : null}
                {hostId && groupId
                  ? message.turns.map((turn) => (
                      <BotGroupTurn
                        key={turn.operationId}
                        hostId={hostId}
                        groupId={groupId}
                        threadId={threadId}
                        turn={turn}
                        align={turnSides.get(turn.operationId) ?? 'left'}
                        line={message.fromItems && message.turns.length === 1 ? message : undefined}
                        detached={message.detached}
                        tabId={tabId}
                        isVisible={isVisible}
                        files={fileContexts.get(turn.botId) ?? null}
                        roomLinks={roomLinks}
                        roomRows={roomRows}
                        session={sessions.get(turn.sessionId)}
                        onStop={onStop}
                        onReply={onReply}
                        scrollMessageToTop={onScrollMessageToTop}
                      />
                    ))
                  : null}
                {message.remoteAsks?.map((ask) => (
                  <BotGroupRemoteAsk key={ask.requestId} ask={ask} />
                ))}
              </div>
            )
          })
        )}
      </NativeChatTranscriptColumn>
    </BotGroupTranscriptOwner>
  )
}
