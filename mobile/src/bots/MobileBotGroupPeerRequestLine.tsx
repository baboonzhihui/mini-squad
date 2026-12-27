import { useState } from 'react'
import { ActivityIndicator, Pressable, Text, View } from 'react-native'
import { Check, CirclePause, CornerDownRight, Hand, Play } from 'lucide-react-native'
import type { BotGroupMessage } from '../../../src/shared/bots/bot-group'
import {
  botGroupHoldLine,
  type BotGroupHoldLine
} from '../../../src/shared/bots/bot-group-handoff-hold'
import {
  botGroupPeerLine,
  type BotGroupPeerLine
} from '../../../src/shared/bots/bot-group-peer-line'
import type { Translate } from '../i18n/mobile-i18n'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import {
  EVENT_GLYPH_SIZE,
  MobileNativeChatEventName,
  MobileNativeChatEventRow
} from '../session/native-chat/transcript/messages/MobileNativeChatEventRow'
import {
  scaledType,
  stylesSheet
} from '../session/native-chat/transcript/messages/mobile-native-chat-message-styles'
import { feedback, radii, spacing, type, typography } from '../theme/mobile-theme'
import { useMobileColors } from '../theme/use-mobile-color-scheme'
import { themedStyleSheet, useThemedStyles } from '../theme/themed-styles'

// No default: a new peer-line kind must fail the typecheck instead of rendering the wrong text.
function peerLineText(t: Translate, line: BotGroupPeerLine): string {
  switch (line.kind) {
    case 'asked':
      return t('bots.groups.peerAsked', '{{from}} asked {{to}}', line)
    case 'told':
      return t('bots.groups.peerTold', '{{from}} told {{to}}', line)
    case 'read':
      return t('bots.groups.peerReadReplyFrom', '{{reader}} read the reply from {{peer}}', line)
    case 'followed':
      return t('bots.groups.peerFollowedUp', '{{bot}} followed up', line)
    case 'items':
      return t('bots.groups.peerReadItems', '{{bot}} read an update to its items', line)
    case 'paused':
      return t(
        'bots.groups.handoffsPaused',
        'Paused after {{count}} hand-offs. Reply to continue.',
        line
      )
  }
}

// Names come back wrapped in this mark, so the drawn line can set them in primary text.
const MARK = '\u0001'

/** The line's names marked, wherever the language puts them. */
function marked(line: BotGroupPeerLine): BotGroupPeerLine {
  const mark = (name: string) => `${MARK}${name}${MARK}`
  switch (line.kind) {
    case 'asked':
    case 'told':
      return { ...line, from: mark(line.from), to: mark(line.to) }
    case 'read':
      return { ...line, reader: mark(line.reader), peer: mark(line.peer) }
    case 'followed':
    case 'items':
      return { ...line, bot: mark(line.bot) }
    case 'paused':
      return line
  }
}

function HoldIcon({ state }: Pick<BotGroupHoldLine, 'state'>) {
  const colors = useMobileColors()
  switch (state) {
    case 'judging':
      return <ActivityIndicator size="small" color={colors.textMuted} />
    case 'needs-you':
      return <Hand size={16} color={colors.statusAmber} strokeWidth={2} />
    case 'redirected':
      return <CornerDownRight size={16} color={colors.textMuted} strokeWidth={2} />
    case 'taken-over':
      return <CirclePause size={16} color={colors.textMuted} strokeWidth={2} />
    case 'continued':
    case 'resumed':
      return <Check size={16} color={colors.textMuted} strokeWidth={2} />
  }
}

/** A stopped chain: a card while its owner is asked, a quiet line otherwise. */
function HoldRow({
  hold: { state, title, detail, guidance },
  fontScale,
  resuming,
  disabled,
  onContinue
}: {
  hold: BotGroupHoldLine
  fontScale: number
  resuming: boolean
  disabled: boolean
  onContinue: (() => void) | undefined
}) {
  const messageStyles = useThemedStyles(stylesSheet)
  const styles = useThemedStyles(pausedStylesSheet)
  const colors = useMobileColors()
  const t = useMobileTranslation()
  const words = scaledType(typography.metaSize, fontScale, 5)
  return (
    <View style={messageStyles.row}>
      <View style={state === 'needs-you' ? styles.banner : styles.quiet}>
        <View style={styles.holdRow}>
          <View style={styles.holdIcon}>
            <HoldIcon state={state} />
          </View>
          <View accessibilityLiveRegion="polite" style={styles.holdWords}>
            <Text style={[styles.holdTitle, words]}>{title}</Text>
            {guidance ? <Text style={[styles.holdTitle, words]}>{guidance}</Text> : null}
            {detail ? <Text style={[styles.holdDetail, words]}>{detail}</Text> : null}
          </View>
        </View>
        {onContinue ? (
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled, busy: resuming }}
            disabled={disabled}
            hitSlop={6}
            onPress={onContinue}
            style={({ pressed }) => [
              styles.button,
              disabled && styles.buttonDisabled,
              pressed && !disabled && styles.buttonPressed
            ]}
          >
            <Play size={13} color={colors.textPrimary} strokeWidth={2} />
            <Text style={styles.buttonText}>
              {resuming
                ? t('bots.groups.resuming', 'Resuming…')
                : t('bots.groups.continueExecution', 'Continue')}
            </Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  )
}

/** A bot-to-bot hand-off, as one quiet line over the turn it starts: who asked or told whom, or whose reply the asker read. */
export function MobileBotGroupPeerRequestLine({
  message,
  fontScale,
  onResumeCircuitBreaker,
  resumeDisabled = false
}: {
  message: BotGroupMessage
  fontScale: number
  onResumeCircuitBreaker?: (message: BotGroupMessage) => Promise<void> | void
  resumeDisabled?: boolean
}) {
  const messageStyles = useThemedStyles(stylesSheet)
  const styles = useThemedStyles(pausedStylesSheet)
  const colors = useMobileColors()
  const t = useMobileTranslation()
  const [resuming, setResuming] = useState(false)
  const [released, setReleased] = useState(false)
  const resumed = released || message.pausedHandoff?.resumed === true
  const line = botGroupPeerLine(message)

  const hold = botGroupHoldLine(message, t)
  const resume = (): void => {
    if (onResumeCircuitBreaker) {
      setResuming(true)
      void Promise.resolve(onResumeCircuitBreaker(message))
        .then(
          () => setReleased(true),
          () => {}
        )
        .finally(() => setResuming(false))
    }
  }

  if (hold) {
    return (
      <HoldRow
        hold={hold}
        fontScale={fontScale}
        resuming={resuming}
        disabled={resuming || resumeDisabled}
        onContinue={hold.canContinue && !released && onResumeCircuitBreaker ? resume : undefined}
      />
    )
  }

  if (line.kind === 'paused') {
    const noticeText = message.text.trim() || peerLineText(t, line)
    const buttonLabel = resumed
      ? message.pausedHandoff
        ? t('bots.groups.resumed', 'Resumed')
        : t('bots.groups.limitCleared', 'Limit cleared')
      : resuming
        ? t('bots.groups.resuming', 'Resuming…')
        : message.pausedHandoff
          ? t('bots.groups.continueExecution', 'Continue')
          : t('bots.groups.clearLimit', 'Clear limit')
    const disabled = resuming || resumed || resumeDisabled
    return (
      <View style={messageStyles.row}>
        <View style={styles.banner}>
          <View style={styles.noticeRow}>
            <CirclePause size={16} color={colors.textMuted} strokeWidth={2} />
            <Text style={[styles.noticeText, scaledType(typography.metaSize, fontScale, 5)]}>
              {noticeText}
            </Text>
          </View>
          {onResumeCircuitBreaker ? (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ disabled, busy: resuming }}
              disabled={disabled}
              hitSlop={6}
              onPress={resume}
              style={({ pressed }) => [
                styles.button,
                disabled && styles.buttonDisabled,
                pressed && !disabled && styles.buttonPressed
              ]}
            >
              {resumed ? (
                <Check size={14} color={colors.agentDone} strokeWidth={2.2} />
              ) : (
                <Play size={13} color={colors.textPrimary} strokeWidth={2} />
              )}
              <Text style={styles.buttonText}>{buttonLabel}</Text>
            </Pressable>
          ) : null}
        </View>
      </View>
    )
  }

  const parts = peerLineText(t, marked(line)).split(MARK)
  const [before, first, between, second, after] = parts
  return (
    <View style={messageStyles.row}>
      <MobileNativeChatEventRow
        icon={<CornerDownRight size={EVENT_GLYPH_SIZE} color={colors.textMuted} strokeWidth={2} />}
        label={parts.join('')}
        fontScale={fontScale}
        wordsLines={2}
      >
        {/* Words, a name, words, a name, words: at most two names, in whatever order the language puts them. */}
        {before}
        {first ? <MobileNativeChatEventName>{first}</MobileNativeChatEventName> : null}
        {between}
        {second ? <MobileNativeChatEventName>{second}</MobileNativeChatEventName> : null}
        {after}
      </MobileNativeChatEventRow>
    </View>
  )
}

const pausedStylesSheet = themedStyleSheet((colors) => ({
  banner: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radii.control,
    borderWidth: 1,
    borderColor: colors.floatingCardBorder,
    backgroundColor: colors.bgRaised
  },
  quiet: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm
  },
  holdRow: {
    flex: 1,
    minWidth: 180,
    flexDirection: 'row',
    gap: spacing.sm
  },
  holdIcon: {
    flexShrink: 0,
    width: 20,
    alignItems: 'center',
    paddingTop: spacing.xxs
  },
  holdWords: {
    flex: 1,
    gap: spacing.xxs
  },
  holdTitle: {
    color: colors.textPrimary
  },
  holdDetail: {
    color: colors.textSecondary
  },
  noticeRow: {
    flex: 1,
    minWidth: 180,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm
  },
  noticeText: {
    flex: 1,
    color: colors.textPrimary
  },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    minHeight: 32,
    paddingHorizontal: spacing.md,
    borderRadius: radii.control,
    borderWidth: 1,
    borderColor: colors.floatingCardBorder,
    backgroundColor: colors.bgRaised
  },
  buttonDisabled: {
    opacity: feedback.disabledOpacity
  },
  buttonPressed: {
    opacity: feedback.pressedOpacity
  },
  buttonText: {
    ...type.buttonCompact,
    color: colors.textPrimary
  }
}))
