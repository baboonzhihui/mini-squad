import { useUiLanguageRevision } from '@/i18n/use-ui-language-revision'
import type { ExecutionHostId } from '../../../../shared/execution-host/execution-host'
import { useTranslate } from '@/i18n/use-translate'
import { memo, useCallback, useMemo } from 'react'
import { useBotGroupTurnRows } from './use-bot-group-turn-rows'
import { EMPTY_EXPANDED_KEYS, useBotGroupTurnTranscript } from './use-bot-group-turn-transcript'
import { Reply, Square } from 'lucide-react'
import { BotGroupDetailsButton } from './BotGroupDetailsButton'
import { BotGroupTurnProgress } from './BotGroupTurnProgress'
import { BotGroupTurnRejection } from './BotGroupTurnRejection'
import { botGroupTurnProgress } from '../../../../shared/bots/bot-group-turn-progress'
import { openGroupTurnMemberChat } from './bot-group-member-chat'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { cn } from '@/lib/class-names'
import { BotAvatarTile } from './BotAvatar'
import type { NativeChatTranscriptRowContext } from '../native-chat/messages/rows/NativeChatTranscriptRow'
import { NativeChatTranscriptRowStack } from '../native-chat/viewport/virtualization/NativeChatTranscriptItems'
import { closeNativeChatSubagentOnEscape } from '../native-chat/subagents/native-chat-open-subagent'
import { useBotAvatarLook } from './bot-avatar-image'
import { botFallback } from '../../../../shared/bots/bot-avatar-fallback'
import {
  botGroupSavedTurnNoReplyKind,
  botGroupSavedTurnStatus,
  botGroupTurnEndFields,
  botGroupTurnHasSavedEnd,
  readBotGroupDisplayTurn,
  type BotGroupMessage,
  type BotGroupTurn as Turn
} from '../../../../shared/bots/bot-group'
import type { BotGroupSession } from './BotGroupSessionReader'
import type { NativeChatTurnStatus } from '../../../../shared/native-chat/transcript/turns/native-chat-turn-status'
import { botGroupPeerLine } from '../../../../shared/bots/bot-group-peer-line'
import { formatAgentTypeLabel } from '../../../../shared/agent-status/presentation/agent-type-label'

import { BotGroupTranscriptOwner, type useBotGroupFileContexts } from './BotGroupTranscriptOwner'
import {
  useNativeChatExplicitFileOpener,
  useNativeChatFileLinkClick
} from '../native-chat/links/actions/use-native-chat-file-link-click'
import { useRecheckNativeChatFileLinksWhenSettled } from '../native-chat/links/actions/use-native-chat-file-link-existence'
import { NativeChatLinkProviders } from '../native-chat/links/actions/NativeChatLinkProviders'
import { NativeChatBotAnswerContext } from '../native-chat/messages/rows/native-chat-bot-answer-context'
import { NativeChatNoUsageLimitDockContext } from '../native-chat/messages/notices/native-chat-no-usage-limit-dock-context'
import type { CommentMarkdownLinkClickHandler } from '@/components/comment-markdown/comment-markdown-element-renderers'
import { routeNativeChatHref } from '../../../../shared/native-chat/file-access/native-chat-href-routing'
import type { BotGroupRoomLinks } from './use-bot-group-room-links'
import { type BotGroupTranscriptRows, useBotGroupTranscriptRows } from './bot-group-transcript-rows'
import { botCodedText, isBotPausedFailureCode } from '../../../../shared/bots/bot-failure-copy'
import { isQuietBotGroupWake } from '../../../../shared/bots/bot-group-quiet-wake'
import { BotGroupPeerRequestLine } from './BotGroupPeerRequestLine'
import { botGroupHandoffRecipients } from '../../../../shared/bots/bot-group-handoff-recipients'
import { useHostBots } from '@/lib/bot-catalog'
import { SquadHandoffCard } from './SquadHandoffCard'
const noItems: never[] = []
export const BotGroupTurn = memo(function BotGroupTurn({
  hostId,
  groupId,
  threadId,
  turn: savedTurn,
  align = 'left',
  line,
  detached,
  session,
  onStop,
  onReply,
  scrollMessageToTop,
  files,
  roomLinks,
  roomRows,
  tabId,
  isVisible
}: {
  /** The group's host, which runs its members. */
  hostId: ExecutionHostId
  groupId?: string
  threadId?: string
  turn: Turn
  align?: 'left' | 'right'
  line?: BotGroupMessage
  detached?: true
  files: ReturnType<typeof useBotGroupFileContexts> extends Map<string, infer Context>
    ? Context | null
    : never
  roomLinks: BotGroupRoomLinks
  roomRows: BotGroupTranscriptRows
  tabId: string
  isVisible: boolean
  session?: BotGroupSession
  onStop: (botId: string) => void
  onReply?: (botId: string) => void
  scrollMessageToTop: (element: HTMLElement) => void
}): React.JSX.Element | null {
  const t = useTranslate()
  useUiLanguageRevision()
  const readTurn = session?.groupTurnItems
  const { turn, journalItems } = useMemo(
    () => readBotGroupDisplayTurn(savedTurn, readTurn),
    [savedTurn, readTurn]
  )
  const bot = useMemo(
    () => ({
      hostId,
      id: turn.botId,
      name: turn.botName,
      avatar: turn.avatar,
      avatarColor: turn.avatarColor,
      avatarOutfit: turn.avatarOutfit
    }),
    [hostId, turn.botId, turn.botName, turn.avatar, turn.avatarColor, turn.avatarOutfit]
  )
  const { src, outfit } = useBotAvatarLook(bot)
  const submissions = session?.submissions ?? noItems
  const { items, toggleExpanded } = useBotGroupTurnRows({
    hostId,
    groupId,
    threadId,
    operationId: turn.operationId,
    hasFrozenItems: turn.frozenItems !== undefined,
    journalItems
  })
  const canHide = Boolean(line || detached)
  const quiet = useMemo(
    () => canHide && isQuietBotGroupWake(turn, items, detached),
    [canHide, turn, items, detached]
  )
  const canonical = items.find((item) => item.body.kind === 'turn')
  const lifecycle = canonical?.body.kind === 'turn' ? canonical.body : null
  const settledLifecycle = lifecycle && lifecycle.state !== 'running' ? lifecycle : null
  const submission = submissions.find(
    (item) => item.clientMessageId === turn.operationId || item.queuedMessageId === turn.operationId
  )
  const queued = session?.queuedMessages.holds(turn.operationId)
  const finished = botGroupTurnHasSavedEnd(turn)
  const working = !finished && !turn.revoked && lifecycle?.state === 'running'
  const pausedStop = isBotPausedFailureCode(turn.failure?.code)
  const rejection =
    (turn.error === undefined ? null : botCodedText(turn.error, turn.failure, t)) ??
    (submission?.dispatchState === 'rejected' ? submission.reason : null)
  const showRejection = rejection !== null && (!pausedStop || !working)
  const savedStatus = !settledLifecycle && !showRejection ? botGroupSavedTurnStatus(turn) : null
  const savedEnded = savedStatus !== null && 'ended' in savedStatus
  const status = useMemo<NativeChatTurnStatus>(
    () =>
      settledLifecycle
        ? {
            thinking: false,
            startedAt: settledLifecycle.startedAt ?? null,
            workedSeconds:
              (settledLifecycle.durationMs ??
                (settledLifecycle.completedAt !== undefined &&
                settledLifecycle.startedAt !== undefined
                  ? settledLifecycle.completedAt - settledLifecycle.startedAt
                  : 0)) / 1000,
            verdict: settledLifecycle.outcome
          }
        : savedStatus && 'workedSeconds' in savedStatus
          ? {
              thinking: false,
              startedAt: null,
              workedSeconds: savedStatus.workedSeconds,
              verdict: savedStatus.verdict
            }
          : {
              thinking: false,
              startedAt: lifecycle?.startedAt ?? null,
              workedSeconds: null,
              verdict: lifecycle?.outcome
            },
    [lifecycle, savedStatus, settledLifecycle]
  )
  const { messages, handoffPayload, subagentKey, openSubagent, rows } = useBotGroupTurnTranscript({
    turn,
    items,
    session,
    submissions,
    working,
    status
  })
  const hostBots = useHostBots(hostId, handoffPayload !== null)
  useBotGroupTranscriptRows(roomRows, turn.operationId, quiet ? noItems : messages)
  useRecheckNativeChatFileLinksWhenSettled(files?.existence ?? null, working)
  const openFileLink = useNativeChatFileLinkClick(
    files?.fileLinkContext ?? null,
    roomLinks.request,
    roomLinks.rootRef
  )
  const openFile = useNativeChatExplicitFileOpener(files?.fileLinkContext ?? null)
  // A member's file paths resolve in its own folder; web links open from the room's tab.
  const onLinkClick = useCallback<CommentMarkdownLinkClickHandler>(
    (event, href) =>
      (routeNativeChatHref(href).kind === 'file' ? openFileLink : roomLinks.onLinkClick)?.(
        event,
        href
      ),
    [openFileLink, roomLinks.onLinkClick]
  )
  const context: NativeChatTranscriptRowContext = {
    runtimeContext: files?.runtimeContext,
    agentName: formatAgentTypeLabel(turn.agent),
    expandSignal: false,
    revealedDiff: null,
    taskListPredecessors: new Map(),
    expandedTurnIds: EMPTY_EXPANDED_KEYS,
    onToggleExpandedTurn: toggleExpanded,
    onOpenSubagent: openSubagent,
    onScrollMessageToTop: scrollMessageToTop,
    onRevealDiff: () => {},
    actionablePromptIds: session?.hostWork?.actionablePromptIds
  }
  const continued = turn.continuedBy !== undefined
  const waiting = !finished && !lifecycle && !showRejection
  const membershipEnded = !finished && turn.revoked && lifecycle?.state !== 'completed'
  const pendingLabel = membershipEnded
    ? t('bots.groups.memberRemoved', 'Member removed')
    : waiting
      ? turn.waitingForMemory
        ? t('bots.groups.waitingForMemory', 'Waiting for the computer to free up')
        : queued
          ? t('components.native-chat.queuedMessages.queued', 'Queued')
          : submission?.dispatchState === 'unknown'
            ? t('bots.groups.deliveryUnconfirmed', 'Delivery unconfirmed')
            : submission?.handoverRecorded && !submission.handedOverAt
              ? t('components.native-chat.queuedMessages.queued', 'Queued')
              : t('bots.groups.starting', 'Starting…')
      : showRejection
        ? pausedStop
          ? undefined
          : t('bots.groups.notStarted', 'Not started')
        : savedEnded && !continued
          ? t('components.agentChildRow.ended', 'Ended')
          : undefined
  const endKind =
    working || showRejection
      ? null
      : botGroupSavedTurnNoReplyKind(
          settledLifecycle && !continued
            ? { reply: null, outcome: botGroupTurnEndFields(settledLifecycle).outcome }
            : turn
        )
  const endLabel =
    endKind === 'stopped'
      ? messages.length > 0
        ? t('bots.groups.turnStopped', 'Stopped')
        : t('components.native-chat.subagents.stoppedBeforeReply', 'Stopped before replying')
      : rows.length > 0 || handoffPayload
        ? null
        : endKind === 'no-reply'
          ? t('components.native-chat.subagents.noReply', 'Ended without a reply')
          : endKind === 'failed'
            ? t('bots.groups.failedWithoutReply', 'Failed without a reply')
            : endKind === 'continued'
              ? t('bots.groups.continuedInNextMessage', 'Continued with your next message')
              : null
  if (quiet) {
    return null
  }
  const isRight = align === 'right'
  const memberChatLabel = t('bots.groups.openMemberChat', "Open {{name}}'s chat in this group", {
    name: turn.botName
  })
  const openMemberChat = (): void => openGroupTurnMemberChat(hostId, turn, { groupId, threadId })
  const progress = working ? botGroupTurnProgress(items) : null
  const hasVisibleBody = Boolean(
    showRejection || endLabel || rows.length > 0 || handoffPayload || progress
  )
  const showPausedLine = line && botGroupPeerLine(line).kind === 'paused'
  return (
    <BotGroupTranscriptOwner
      context={files}
      sessionId={turn.sessionId}
      tabId={tabId}
      isVisible={isVisible}
    >
      {showPausedLine ? <BotGroupPeerRequestLine message={line} /> : null}
      {/* File links open on the member's host; room links go to the room. */}
      <NativeChatLinkProviders links={{ onLinkClick, openFile }}>
        <section
          data-group-turn={turn.operationId}
          data-group-bot={turn.botId}
          data-group-align={align}
          className={cn('group/turn flex flex-col gap-1.5', isRight ? 'items-end' : 'items-start')}
          onKeyDown={(event) => closeNativeChatSubagentOnEscape(event, subagentKey)}
        >
          <div className={cn('flex max-w-[85%] items-center gap-2', isRight && 'flex-row-reverse')}>
            <button
              type="button"
              title={memberChatLabel}
              aria-label={memberChatLabel}
              className={cn(
                'inline-flex cursor-pointer items-center gap-2 rounded-md py-0.5 transition-opacity hover:opacity-85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                isRight && 'flex-row-reverse'
              )}
              onClick={openMemberChat}
            >
              <span role="img" aria-label={turn.botName} className="shrink-0">
                <BotAvatarTile
                  src={src}
                  outfit={outfit}
                  fallback={botFallback(bot)}
                  className="size-6 text-xs"
                />
              </span>
              <span className="text-xs font-medium text-chat-foreground hover:underline">
                {turn.botName}
              </span>
            </button>
            {waiting && !membershipEnded && turn.waitingForMemory ? (
              <Tooltip>
                <TooltipTrigger asChild>
                  <span tabIndex={0} className="text-xs text-chat-foreground-faint">
                    {pendingLabel}
                  </span>
                </TooltipTrigger>
                <TooltipContent side="top" sideOffset={4}>
                  {t(
                    'bots.groups.waitingForMemoryHint',
                    'Free memory is low and another group is still working. This starts by itself when its turn comes.'
                  )}
                </TooltipContent>
              </Tooltip>
            ) : pendingLabel ? (
              <span className="text-xs text-chat-foreground-faint">{pendingLabel}</span>
            ) : null}
            <div className="flex items-center gap-0.5 opacity-0 transition-opacity group-hover/turn:opacity-100 group-focus-within/turn:opacity-100">
              {!turn.revoked && !showRejection && (working || waiting) ? (
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label={t('bots.groups.stopValue', 'Stop {{value0}}', {
                    value0: turn.botName
                  })}
                  onClick={() => onStop(turn.botId)}
                >
                  <Square className="size-3" />
                </Button>
              ) : null}
              {onReply ? (
                <Button
                  variant="ghost"
                  size="icon-xs"
                  aria-label={t('bots.groups.replyToValue', 'Reply to {{value0}}', {
                    value0: turn.botName
                  })}
                  onClick={() => onReply(turn.botId)}
                >
                  <Reply className="size-3.5" />
                </Button>
              ) : null}
              <BotGroupDetailsButton label={memberChatLabel} onOpen={openMemberChat} />
            </div>
          </div>
          {hasVisibleBody ? (
            <div
              className={cn(
                'w-fit max-w-[85%] space-y-3 rounded-2xl border px-4 py-3 text-left',
                isRight
                  ? 'rounded-tr-sm border-primary/25 bg-primary/10'
                  : 'rounded-tl-sm border-border/70 bg-muted/40'
              )}
            >
              {showRejection ? (
                <BotGroupTurnRejection hostId={hostId} turn={turn} words={rejection} />
              ) : null}
              {rows.length > 0 ? (
                <NativeChatBotAnswerContext value>
                  <NativeChatNoUsageLimitDockContext value>
                    <NativeChatTranscriptRowStack slots={rows} context={context} />
                  </NativeChatNoUsageLimitDockContext>
                </NativeChatBotAnswerContext>
              ) : null}
              {handoffPayload ? (
                <SquadHandoffCard
                  payload={handoffPayload}
                  recipients={botGroupHandoffRecipients(turn, hostBots)}
                />
              ) : null}
              {progress ? (
                <BotGroupTurnProgress
                  progress={progress}
                  onOpenChat={openMemberChat}
                  onStop={() => onStop(turn.botId)}
                />
              ) : null}
              {endLabel ? <p className="text-sm text-chat-foreground-faint">{endLabel}</p> : null}
            </div>
          ) : null}
        </section>
      </NativeChatLinkProviders>
    </BotGroupTranscriptOwner>
  )
})
