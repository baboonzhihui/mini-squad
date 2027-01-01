// Compact question text + optional first-image thumbnail shown under a single-item bot ask line in chat.
import { useContext } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import type { BotItemNoteItem } from '../../../../../../src/shared/bots/bot-item-note'
import type { BotItemNoteAskPreview } from '../../../../../../src/shared/bots/bot-item-note-lines'
import type { NativeChatBotAskedItem } from '../../../../../../src/shared/native-chat/transcript/bot-chat/native-chat-bot-chat-rows'
import { useMobileBotItemAsk } from '../../../../bots/items/use-mobile-bot-item-ask'
import { MobileBotItemImageThumb } from '../../../../bots/items/MobileBotItemImageThumb'
import { useMobileTranslation } from '../../../../i18n/use-mobile-translation'
import { pressedStyle, radii, spacing } from '../../../../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../../../../theme/themed-styles'
import { MobileNativeChatRowOverlaysContext } from '../message-actions/mobile-native-chat-row-overlays'
import { useMobileNativeChatRowVisible } from '../viewport/mobile-native-chat-row-visibility'
import { scaledType } from './mobile-native-chat-message-styles'

const LINE_SIZE = 13

export function MobileNativeChatBotItemAskPreview({
  item,
  asked,
  preview,
  rowId,
  fontScale,
  open
}: {
  item: BotItemNoteItem
  asked: NativeChatBotAskedItem | undefined
  preview: BotItemNoteAskPreview
  rowId: string
  fontScale: number
  open: ((itemUid: string) => void) | null
}): React.JSX.Element {
  const styles = useThemedStyles(stylesSheet)
  const t = useMobileTranslation()
  const { imageSource } = useContext(MobileNativeChatRowOverlaysContext)
  const images = preview.images?.length ? preview.images : null
  const visible = useMobileNativeChatRowVisible(images ? rowId : null)
  const questionText =
    preview.question || (images ? t('chat.nativeChatProse.attachedImage', 'Attached image') : '')
  const { state, part } = useMobileBotItemAsk(asked, rowId)
  const settled =
    state === 'answered'
      ? part
        ? t('bots.items.chat.askAnsweredPart', '{{count}} of {{total}} answered', part)
        : t('bots.items.chat.askAnswered', 'Answered')
      : state === 'done'
        ? t('bots.items.chat.askDone', 'Done')
        : state === 'canceled'
          ? t('bots.items.chat.askCanceled', 'Canceled')
          : state === 'ended'
            ? t('bots.items.chat.askNoReply', 'No reply needed')
            : null
  const body = (
    <>
      <View style={styles.textColumn}>
        {settled ? (
          <Text style={[styles.settled, scaledType(LINE_SIZE - 1, fontScale, 5)]}>{settled}</Text>
        ) : null}
        {questionText ? (
          <Text
            style={[
              styles.question,
              settled !== null && styles.settled,
              scaledType(LINE_SIZE, fontScale, 5)
            ]}
            numberOfLines={2}
            ellipsizeMode="tail"
          >
            {questionText}
          </Text>
        ) : null}
      </View>
      {images ? (
        <MobileBotItemImageThumb
          images={images}
          source={imageSource ?? null}
          size={44}
          visible={visible}
        />
      ) : null}
    </>
  )
  const label = [item.title, settled, questionText].filter(Boolean).join(': ')
  return open ? (
    <Pressable
      testID="bot-item-chat-ask-preview"
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityHint={t('bots.items.chat.opensInItems', 'Opens in Items')}
      onPress={() => open(item.uid)}
      style={({ pressed }) => [styles.card, pressed && pressedStyle]}
    >
      {body}
    </Pressable>
  ) : (
    <View
      testID="bot-item-chat-ask-preview"
      accessible
      accessibilityLabel={label}
      style={styles.card}
    >
      {body}
    </View>
  )
}

const stylesSheet = themedStyleSheet((colors) => ({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radii.surface,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: colors.borderSubtle,
    backgroundColor: colors.bgRaised
  },
  textColumn: { flex: 1, minWidth: 0 },
  question: { color: colors.textPrimary },
  settled: { color: colors.textMuted }
}))
