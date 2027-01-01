import type { BotGroupRoomRow } from '../../../src/shared/bots/bot-group-room-order'
// One post in a group room: the owner's message or a member's request line, the turns it started, and
// its questions to bots on paired computers.
import { useMemo } from 'react'
import { Text, View } from 'react-native'
import {
  botGroupOwnerMessageBlocks,
  type BotGroupMessage,
  type BotGroupTurn
} from '../../../src/shared/bots/bot-group'
import type { NativeChatMessage } from '../../../src/shared/native-chat/native-chat-types'
import { stripSentImagePromptMarkers } from '../../../src/shared/native-chat/transcript/images/native-chat-sent-image-prompt-markers'
import { MobileNativeChatMessage } from '../session/native-chat/transcript/messages/MobileNativeChatMessage'
import type { BotGroupTurnSides } from '../../../src/shared/bots/use-bot-group-turn-sides'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { MobileNativeChatMessageTime } from '../session/native-chat/transcript/messages/MobileNativeChatMessageTime'
import {
  scaledType,
  stylesSheet as messageStylesSheet
} from '../session/native-chat/transcript/messages/mobile-native-chat-message-styles'
import { layout, radii, spacing, type } from '../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../theme/themed-styles'
import type { RpcClient } from '../transport/rpc/rpc-client-contract'
import { MobileBotGroupPeerRequestLine } from './MobileBotGroupPeerRequestLine'
import { canHideQuietBotGroupMessage } from '../../../src/shared/bots/bot-group-quiet-wake'
import { MobileBotGroupRemoteAsk } from './MobileBotGroupRemoteAsk'
import { MobileBotGroupTurn, type MobileBotGroupSession } from './MobileBotGroupTurns'
import { MobileUserAvatar } from './MobileUserAvatar'
import type { BotGroupMemberChatAction } from './use-mobile-bot-group-room-actions'

export function MobileBotGroupPost({
  message,
  turnSides,
  client,
  visible = true,
  botFolderById,
  sessions,
  fontScale,
  onStop,
  onReply,
  onResumeCircuitBreaker,
  resumeDisabled = false,
  memberChatForTurn
}: {
  message: BotGroupRoomRow
  turnSides: BotGroupTurnSides
  client: RpcClient
  visible?: boolean
  botFolderById: ReadonlyMap<string, string | undefined>
  sessions: ReadonlyMap<string, MobileBotGroupSession>
  fontScale: number
  onStop: (botId: string) => void
  onReply: (botId: string) => void
  onResumeCircuitBreaker?: (message: BotGroupMessage) => Promise<void> | void
  resumeDisabled?: boolean
  memberChatForTurn?: (
    turn: Pick<BotGroupTurn, 'botId' | 'sessionId' | 'revoked'>
  ) => BotGroupMemberChatAction | undefined
}) {
  const messageStyles = useThemedStyles(messageStylesSheet)
  const styles = useThemedStyles(stylesSheet)
  const t = useMobileTranslation()
  // Memoized on message alone so pinch-zoom fontScale steps never rescan text or rebuild blocks.
  const ownerMessage = useMemo<NativeChatMessage | null>(() => {
    if (message.author.kind !== 'owner') {
      return null
    }
    return {
      id: message.id,
      role: 'user',
      // The photos show under the words, so the [Image #N] the send wrote go, as on desktop.
      blocks: botGroupOwnerMessageBlocks({
        ...message,
        text: stripSentImagePromptMarkers(message.text, message.images?.length ?? 0)
      }),
      timestamp: message.createdAt,
      source: 'transcript',
      ...(message.automationRun ? { automationRun: message.automationRun } : {})
    }
  }, [message])
  return (
    <View>
      {message.detached ? null : ownerMessage ? (
        <>
          {/* An automation's post draws as its run's row, not as something the owner said. */}
          {ownerMessage.automationRun ? null : (
            <View style={styles.owner}>
              <Text
                style={[
                  styles.ownerName,
                  scaledType(type.chatAuthor.fontSize, fontScale, NAME_LEADING)
                ]}
              >
                {t('bots.groups.you', 'You')}
              </Text>
              <MobileUserAvatar />
            </View>
          )}
          <MobileNativeChatMessage message={ownerMessage} fontScale={fontScale} withoutMeta />
          {/* A room is read later, so your own posts keep their time, as the bots' turns do. */}
          <View style={[messageStyles.meta, styles.ownerTime]}>
            <MobileNativeChatMessageTime timestamp={message.createdAt} fontScale={fontScale} />
          </View>
        </>
      ) : canHideQuietBotGroupMessage(message) ? null : (
        <MobileBotGroupPeerRequestLine
          message={message}
          fontScale={fontScale}
          onResumeCircuitBreaker={onResumeCircuitBreaker}
          resumeDisabled={resumeDisabled}
        />
      )}
      {message.turns.map((turn) => {
        const memberChat = memberChatForTurn?.(turn)
        const side = turnSides.get(turn.operationId)
        return (
          <View key={turn.operationId} style={side && [styles.bot, styles[side]]}>
            <MobileBotGroupTurn
              groupId={message.groupId}
              threadId={message.threadId}
              turn={turn}
              line={canHideQuietBotGroupMessage(message) ? message : undefined}
              detached={message.detached}
              client={client}
              visible={visible}
              folderId={botFolderById.get(turn.botId)}
              session={sessions.get(turn.sessionId)}
              fontScale={fontScale}
              onStop={() => onStop(turn.botId)}
              onReply={() => onReply(turn.botId)}
              onResumeCircuitBreaker={onResumeCircuitBreaker}
              resumeDisabled={resumeDisabled}
              onOpenMemberChat={memberChat?.onPress}
              memberChatOpensHome={memberChat?.opensHome}
            />
          </View>
        )
      })}
      {message.remoteAsks?.map((ask) => (
        <MobileBotGroupRemoteAsk key={ask.requestId} ask={ask} fontScale={fontScale} />
      ))}
    </View>
  )
}

const NAME_LEADING = type.chatAuthor.lineHeight - type.chatAuthor.fontSize
/** How far a bot's reply stays off the other side, so sides read at a glance on a narrow screen. */
const SIDE_GAP = spacing.xl

const stylesSheet = themedStyleSheet((colors) => ({
  owner: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: spacing.sm,
    paddingHorizontal: layout.screenInset,
    paddingTop: spacing.sm
  },
  ownerName: { ...type.chatAuthor, color: colors.textPrimary },
  bot: {
    marginVertical: spacing.xs,
    marginHorizontal: spacing.sm,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    borderRadius: radii.surface
  },
  left: { marginRight: SIDE_GAP },
  right: { marginLeft: SIDE_GAP, backgroundColor: colors.bgPanel },
  ownerTime: {
    alignSelf: 'flex-end',
    paddingHorizontal: spacing.lg,
    marginTop: -spacing.xs
  }
}))
