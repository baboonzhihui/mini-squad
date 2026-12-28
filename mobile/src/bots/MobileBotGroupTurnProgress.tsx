import { ActivityIndicator, Text, View } from 'react-native'
import { Check, TriangleAlert } from 'lucide-react-native'
import { useNow } from '../hooks/use-now'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { spacing, typography } from '../theme/mobile-theme'
import { scaledType } from '../session/native-chat/transcript/messages/mobile-native-chat-message-styles'
import { themedStyleSheet, useThemedStyles } from '../theme/themed-styles'
import { useMobileColors } from '../theme/use-mobile-color-scheme'
import { formatMobileNativeChatDuration } from '../session/native-chat/transcript/messages/native-chat-turn-status-copy'
import type { BotGroupTurnProgress } from '../../../src/shared/bots/bot-group-turn-progress'
import { botGroupTurnProgressLines } from '../../../src/shared/bots/bot-group-turn-progress-copy'

/** What a running member has done and is doing, as the desktop's room says it. */
export function MobileBotGroupTurnProgress({
  progress,
  fontScale
}: {
  progress: BotGroupTurnProgress
  fontScale: number
}) {
  const t = useMobileTranslation()
  const colors = useMobileColors()
  const styles = useThemedStyles(stylesSheet)
  const { done, now, stall } = botGroupTurnProgressLines(progress, useNow(1000), t)
  const text = [styles.text, scaledType(typography.metaSize, fontScale, 4)]
  const time = (ms: number): string => formatMobileNativeChatDuration(ms / 1000, t)
  return (
    <View style={styles.lines}>
      {done.map((stage) => (
        <View key={stage.phase} style={styles.line}>
          <Check size={13} color={colors.statusGreen} strokeWidth={2.4} />
          <Text style={[...text, styles.grow]} numberOfLines={1}>
            {stage.text}
          </Text>
          <Text style={text}>{time(stage.ms)}</Text>
        </View>
      ))}
      <View style={styles.line}>
        <ActivityIndicator size={13} color={colors.textSecondary} />
        <Text style={[...text, styles.grow]} numberOfLines={1}>
          <Text style={styles.now}>{now.text}</Text>
          {now.detail ? ` ${now.detail}` : ''}
        </Text>
        {now.ms === null ? null : <Text style={text}>{time(now.ms)}</Text>}
      </View>
      {stall ? (
        <View style={styles.line} accessibilityRole="alert">
          <TriangleAlert size={13} color={colors.statusAmber} strokeWidth={2.4} />
          <Text style={[...text, styles.grow, styles.stall]}>{stall}</Text>
        </View>
      ) : null}
    </View>
  )
}

const stylesSheet = themedStyleSheet((colors) => ({
  lines: { gap: spacing.xs, paddingHorizontal: spacing.lg, paddingBottom: spacing.sm },
  line: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
  grow: { flex: 1, minWidth: 0 },
  text: { color: colors.textMuted },
  now: { color: colors.textPrimary },
  stall: { color: colors.statusAmber }
}))
