import { useState } from 'react'
import { Pressable, Text, View } from 'react-native'
import {
  ArrowRightLeft,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  FileCode2,
  ShieldAlert,
  Target
} from 'lucide-react-native'
import {
  isSquadHandoffPath,
  type SquadHandoffPayload
} from '../../../src/shared/squad/handoff-protocol'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { useNativeChatProseText } from '../session/native-chat/preferences/native-chat-text-settings'
import { MobileNativeChatMarkdown } from '../session/native-chat/transcript/message-content/MobileNativeChatMarkdown'
import { feedback, layout, radii, spacing, type } from '../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../theme/themed-styles'
import { useMobileColors } from '../theme/use-mobile-color-scheme'

function HandoffMarkdown({ text, fontScale }: { text: string; fontScale: number }) {
  const prose = useNativeChatProseText(fontScale, false)
  return <MobileNativeChatMarkdown content={text} tone="reply" rangeSelectable {...prose} />
}

/** Collapsible 6-field Squad handoff summary card matching desktop SquadHandoffCard. */
export function MobileSquadHandoffCard({
  payload,
  fontScale = 1
}: {
  payload: SquadHandoffPayload
  fontScale?: number
}) {
  const styles = useThemedStyles(stylesSheet)
  const colors = useMobileColors()
  const t = useMobileTranslation()
  const [expanded, setExpanded] = useState(true)
  const summaryTitle = payload.goal.replace(/[`*]/g, '')

  return (
    <View style={styles.card}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        onPress={() => setExpanded((current) => !current)}
        style={({ pressed }) => [styles.header, pressed && styles.pressed]}
      >
        <View style={styles.badge}>
          <ArrowRightLeft size={12} color={colors.accentBlue} strokeWidth={2} />
          <Text style={styles.badgeText}>
            {t('bots.groups.handoffCard.badge', 'Handoff summary')}
          </Text>
        </View>
        <Text style={styles.summaryTitle} numberOfLines={1}>
          {summaryTitle}
        </Text>
        {expanded ? (
          <ChevronDown size={16} color={colors.textMuted} strokeWidth={2} />
        ) : (
          <ChevronRight size={16} color={colors.textMuted} strokeWidth={2} />
        )}
      </Pressable>

      {expanded ? (
        <View style={styles.body}>
          <View style={styles.section}>
            <View style={styles.labelRow}>
              <Target size={13} color={colors.accentBlue} strokeWidth={2} />
              <Text style={styles.label}>{t('bots.groups.handoffCard.goal', 'Goal')}</Text>
            </View>
            <View style={styles.valueIndent}>
              <HandoffMarkdown text={payload.goal} fontScale={fontScale} />
            </View>
          </View>

          <View style={styles.section}>
            <View style={styles.labelRow}>
              <CheckCircle2 size={13} color={colors.agentDone} strokeWidth={2} />
              <Text style={styles.label}>
                {t('bots.groups.handoffCard.completed', 'Completed')}
              </Text>
            </View>
            <View style={styles.valueIndent}>
              <HandoffMarkdown text={payload.completed} fontScale={fontScale} />
            </View>
          </View>

          <View style={styles.section}>
            <View style={styles.labelRow}>
              <FileCode2 size={13} color={colors.skillToken} strokeWidth={2} />
              <Text style={styles.label}>
                {t('bots.groups.handoffCard.changedFiles', 'Changed files')}
              </Text>
            </View>
            <View style={[styles.valueIndent, styles.filesWrap]}>
              {payload.changedFiles.map((file) =>
                isSquadHandoffPath(file) ? (
                  <View key={file} style={styles.fileChip}>
                    <Text style={styles.fileChipText} selectable>
                      {file}
                    </Text>
                  </View>
                ) : (
                  <View key={file} style={styles.fullWidth}>
                    <HandoffMarkdown text={file} fontScale={fontScale} />
                  </View>
                )
              )}
            </View>
          </View>

          <View style={styles.section}>
            <View style={styles.labelRow}>
              <ArrowRightLeft size={13} color={colors.statusAmberText} strokeWidth={2} />
              <Text style={styles.label}>
                {t('bots.groups.handoffCard.nextAction', 'Next action')}
              </Text>
            </View>
            <View style={styles.valueIndent}>
              <HandoffMarkdown text={payload.nextAction} fontScale={fontScale} />
            </View>
          </View>

          <View style={styles.section}>
            <View style={styles.labelRow}>
              <ShieldAlert size={13} color={colors.statusRed} strokeWidth={2} />
              <Text style={styles.label}>
                {t('bots.groups.handoffCard.constraints', 'Constraints')}
              </Text>
            </View>
            <View style={styles.valueIndent}>
              <HandoffMarkdown text={payload.constraints} fontScale={fontScale} />
            </View>
          </View>

          <View style={styles.section}>
            <View style={styles.labelRow}>
              <CheckCircle2 size={13} color={colors.accentBlue} strokeWidth={2} />
              <Text style={styles.label}>
                {t('bots.groups.handoffCard.acceptanceCriteria', 'Acceptance criteria')}
              </Text>
            </View>
            <View style={styles.valueIndent}>
              <HandoffMarkdown text={payload.acceptanceCriteria} fontScale={fontScale} />
            </View>
          </View>
        </View>
      ) : null}
    </View>
  )
}

const stylesSheet = themedStyleSheet((colors) => ({
  card: {
    marginHorizontal: layout.screenInset,
    marginVertical: spacing.xs,
    borderRadius: radii.control,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    backgroundColor: colors.chatPanel,
    overflow: 'hidden'
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm
  },
  pressed: {
    opacity: feedback.pressedOpacity
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    flexShrink: 0,
    paddingHorizontal: spacing.xsm,
    paddingVertical: spacing.xxs,
    borderRadius: radii.mark,
    backgroundColor: colors.skillTokenSurface
  },
  badgeText: {
    ...type.badge,
    color: colors.accentBlue
  },
  summaryTitle: {
    flex: 1,
    minWidth: 0,
    ...type.rowSubtitle,
    fontWeight: '600',
    color: colors.textPrimary
  },
  body: {
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingTop: spacing.sm,
    paddingBottom: spacing.md,
    borderTopWidth: 1,
    borderTopColor: colors.borderSubtle
  },
  section: {
    gap: spacing.xxs
  },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xsm
  },
  label: {
    ...type.chatMeta,
    fontWeight: '600',
    color: colors.textSecondary
  },
  valueIndent: {
    minWidth: 0,
    paddingLeft: spacing.lg + spacing.xxs
  },
  filesWrap: {
    minWidth: 0,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.xsm,
    paddingTop: spacing.xxs
  },
  fileChip: {
    maxWidth: '100%',
    flexShrink: 1,
    paddingHorizontal: spacing.xsm,
    paddingVertical: spacing.xxs,
    borderRadius: radii.mark,
    borderWidth: 1,
    borderColor: colors.borderSubtle,
    backgroundColor: colors.bgRaised
  },
  fileChipText: {
    ...type.codeDense,
    flexShrink: 1,
    color: colors.textPrimary
  },
  fullWidth: {
    width: '100%'
  }
}))
