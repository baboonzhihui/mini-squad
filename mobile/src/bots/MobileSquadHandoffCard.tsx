import { useContext, useState, type ReactNode } from 'react'
import { Pressable, Text, View } from 'react-native'
import {
  ArrowRight,
  ArrowRightLeft,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  FileCode2,
  ShieldAlert,
  Target,
  type LucideIcon
} from 'lucide-react-native'
import {
  isSquadHandoffPath,
  type SquadHandoffPayload
} from '../../../src/shared/squad/handoff-protocol'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { useNativeChatProseText } from '../session/native-chat/preferences/native-chat-text-settings'
import { MobileMarkdownCodeWrapContext } from '../components/markdown/blocks/mobile-markdown-code-wrap'
import { MobileNativeChatMarkdown } from '../session/native-chat/transcript/message-content/MobileNativeChatMarkdown'
import { MobileNativeChatTailReleaseContext } from '../session/native-chat/transcript/viewport/mobile-native-chat-tail-release'
import { feedback, layout, radii, spacing, type } from '../theme/mobile-theme'
import { themedStyleSheet, useThemedStyles } from '../theme/themed-styles'
import { useMobileColors } from '../theme/use-mobile-color-scheme'

function HandoffMarkdown({ text, fontScale }: { text: string; fontScale: number }) {
  const prose = useNativeChatProseText(fontScale, false)
  return <MobileNativeChatMarkdown content={text} tone="reply" rangeSelectable {...prose} />
}

function HandoffField({
  icon: Icon,
  color,
  label,
  children
}: {
  icon: LucideIcon
  color: string
  label: string
  children: ReactNode
}) {
  const styles = useThemedStyles(stylesSheet)
  return (
    <View style={styles.section}>
      <View style={styles.labelRow}>
        <Icon size={13} color={color} strokeWidth={2} />
        <Text style={styles.label}>{label}</Text>
      </View>
      <View style={styles.valueIndent}>{children}</View>
    </View>
  )
}

/** The 6-field hand-off, as desktop's SquadHandoffCard: closed it says who takes over and the goal. */
export function MobileSquadHandoffCard({
  payload,
  recipients,
  fontScale = 1
}: {
  payload: SquadHandoffPayload
  /** Names of the members the hand-off reached. */
  recipients: readonly string[]
  fontScale?: number
}) {
  const styles = useThemedStyles(stylesSheet)
  const colors = useMobileColors()
  const t = useMobileTranslation()
  const [expanded, setExpanded] = useState(false)
  const releaseTail = useContext(MobileNativeChatTailReleaseContext)
  const Chevron = expanded ? ChevronDown : ChevronRight

  return (
    <View style={styles.card}>
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        onPress={() => {
          if (!expanded) {
            releaseTail?.()
          }
          setExpanded(!expanded)
        }}
        style={({ pressed }) => [styles.header, pressed && styles.pressed]}
      >
        <View style={styles.headerText}>
          <View style={styles.headline}>
            <View style={styles.badge}>
              <ArrowRightLeft size={12} color={colors.accentBlue} strokeWidth={2} />
              <Text style={styles.badgeText}>
                {t('bots.groups.handoffCard.badge', 'Handoff summary')}
              </Text>
            </View>
            {recipients.length > 0 ? (
              <View style={styles.recipients}>
                <ArrowRight size={12} color={colors.textMuted} strokeWidth={2} />
                <Text style={styles.recipientNames}>
                  {recipients.map((name) => `@${name}`).join(' ')}
                </Text>
              </View>
            ) : null}
          </View>
          {expanded ? null : (
            <Text style={styles.summaryGoal} numberOfLines={3}>
              {payload.goal.replace(/[`*]/g, '')}
            </Text>
          )}
        </View>
        <Chevron size={16} color={colors.textMuted} strokeWidth={2} />
      </Pressable>

      {expanded ? (
        <MobileMarkdownCodeWrapContext.Provider value>
          <View style={styles.body}>
            <HandoffField
              icon={Target}
              color={colors.accentBlue}
              label={t('bots.groups.handoffCard.goal', 'Goal')}
            >
              <HandoffMarkdown text={payload.goal} fontScale={fontScale} />
            </HandoffField>
            <HandoffField
              icon={CheckCircle2}
              color={colors.agentDone}
              label={t('bots.groups.handoffCard.completed', 'Completed')}
            >
              <HandoffMarkdown text={payload.completed} fontScale={fontScale} />
            </HandoffField>
            <HandoffField
              icon={FileCode2}
              color={colors.skillToken}
              label={t('bots.groups.handoffCard.changedFiles', 'Changed files')}
            >
              <View style={styles.filesWrap}>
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
            </HandoffField>
            <HandoffField
              icon={ArrowRightLeft}
              color={colors.statusAmberText}
              label={t('bots.groups.handoffCard.nextAction', 'Next action')}
            >
              <HandoffMarkdown text={payload.nextAction} fontScale={fontScale} />
            </HandoffField>
            <HandoffField
              icon={ShieldAlert}
              color={colors.statusRed}
              label={t('bots.groups.handoffCard.constraints', 'Constraints')}
            >
              <HandoffMarkdown text={payload.constraints} fontScale={fontScale} />
            </HandoffField>
            <HandoffField
              icon={CheckCircle2}
              color={colors.accentBlue}
              label={t('bots.groups.handoffCard.acceptanceCriteria', 'Acceptance criteria')}
            >
              <HandoffMarkdown text={payload.acceptanceCriteria} fontScale={fontScale} />
            </HandoffField>
          </View>
        </MobileMarkdownCodeWrapContext.Provider>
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
    alignItems: 'flex-start',
    gap: spacing.sm,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm
  },
  headerText: {
    flex: 1,
    minWidth: 0,
    gap: spacing.xs
  },
  headline: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    columnGap: spacing.sm,
    rowGap: spacing.xs
  },
  recipients: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    minWidth: 0,
    flexShrink: 1
  },
  recipientNames: {
    ...type.chatMeta,
    fontWeight: '600',
    flexShrink: 1,
    color: colors.textPrimary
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
  summaryGoal: {
    ...type.rowSubtitle,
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
