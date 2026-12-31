import { botTarget, callBotRpc } from '@/lib/bot-hosts'
import { botGroupReplyDraft } from '../../../../shared/bots/bot-group-mentions'
import { useBotGroupFileContexts } from './BotGroupTranscriptOwner'
import { translate } from '@/i18n/i18n'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useAppStore } from '@/store'
import { toast } from 'sonner'
import { useBots } from '@/lib/bot-catalog'
import { useBotGroups } from '@/lib/bot-group-list'
import { botGroupRoomLabel } from '@/lib/bot-group-room-label'
import { useBotGroupTranscript } from './use-bot-group-transcript'
import { useBotGroupRoomRead } from './use-bot-group-room-read'
import {
  botGroupOwnerMessageBlocks,
  botGroupRoom,
  findBotGroupRoom,
  type BotGroupMessage,
  type BotGroupTurn as Turn
} from '../../../../shared/bots/bot-group'
import { NativeChatComposer } from '../native-chat/composer/NativeChatComposer'
import { NativeChatPaneFileDropSurface } from '../native-chat/attachments/intake/NativeChatPaneFileDropSurface'
import { useBotGroupComposerRoom } from './use-bot-group-composer-room'
import { useBotGroupComposerTransport } from './use-bot-group-composer-transport'
import { useBotTranscriptFollow } from './use-bot-transcript-follow'
import { NativeChatMentionNamesContext } from '../native-chat/native-chat-markdown-mentions'
import { botGroupRoomTimeline } from '../../../../shared/bots/bot-group-room-order'
import { NativeChatTranscriptViewport } from '../native-chat/NativeChatTranscriptViewport'
import { NativeChatDock, NativeChatDockTranscript } from '../native-chat/pane/dock/NativeChatDock'
import { useNativeChatSurface } from '../native-chat/use-native-chat-surface'
import { NativeChatSurface, NativeChatSurfaceFindBar } from '../native-chat/NativeChatSurface'
import { useBotGroupLinkContextFor, type BotGroupRoomLinks } from './use-bot-group-room-links'
import { BotGroupSessionReader, type BotGroupSession } from './BotGroupSessionReader'
import { BotGroupTranscriptRows, useBotGroupTranscriptRows } from './bot-group-transcript-rows'
import type { NativeChatMessage } from '../../../../shared/native-chat/native-chat-types'
import { BotGroupApprovalDock } from './BotGroupApprovalDock'
import { BotGroupItemAskDock } from './BotGroupItemAskDock'
import { BotGroupHeaderBar, useBotGroupBoundBranch } from './BotGroupHeaderBar'
import { BotGroupOldThreadNote } from './BotGroupOldThreadNote'
import { BotGroupTranscriptContent } from './BotGroupTranscriptContent'
import { usePublishBotGroupMemberLaunches } from './bot-group-member-models-store'
import {
  readNativeChatDraftCache,
  writeNativeChatDraftCache
} from '../native-chat/drafts/native-chat-draft-views'
import type { NativeChatComposerHandle } from '../native-chat/composer/native-chat-composer-types'

const EMPTY_MESSAGES: BotGroupMessage[] = []

export function BotGroupChat({
  roomId,
  tabId,
  isVisible,
  isFocusedGroup
}: {
  /** The room tab's entity: the group's id, or one of its threads'. */
  roomId: string
  tabId: string
  isVisible: boolean
  isFocusedGroup: boolean
}): React.JSX.Element {
  const groups = useBotGroups()
  const place = findBotGroupRoom(groups, roomId)
  const placeGroup = place?.group
  const threadId = place?.threadId
  // Thread rooms derive a `{ ...group, members }` view; memoize so `readers` stays stable while transcript data is loading.
  const found = useMemo(
    () => (placeGroup ? botGroupRoom(placeGroup, threadId) : undefined),
    [placeGroup, threadId]
  )
  const roomName = placeGroup ? botGroupRoomLabel(placeGroup, threadId) : undefined
  useEffect(() => {
    if (roomName) {
      useAppStore.getState().setTabLabel(tabId, roomName)
    }
  }, [tabId, roomName])
  const bots = useBots()

  const [error, setError] = useState<string | null>(null)
  const [sessions, setSessions] = useState<ReadonlyMap<string, BotGroupSession>>(() => new Map())
  const report = useCallback(
    (sessionId: string, session: BotGroupSession | null) =>
      setSessions((current) => {
        if (session ? current.get(sessionId) === session : !current.has(sessionId)) {
          return current
        }
        const next = new Map(current)
        if (session) {
          next.set(sessionId, session)
        } else {
          next.delete(sessionId)
        }
        return next
      }),
    []
  )
  const { data, apply, loadEarlier } = useBotGroupTranscript(
    place?.group,
    threadId,
    isVisible,
    setError
  )
  const group = data?.group ?? found
  const boundBranch = useBotGroupBoundBranch(group, bots)
  const fileContexts = useBotGroupFileContexts(bots, group, tabId)
  const roomContext = (group && fileContexts.get(group.id)) ?? null
  useBotGroupRoomRead(group?.folderWorkspaceId, isVisible)
  const loaded = data?.messages ?? EMPTY_MESSAGES
  const messages = useMemo(
    () => botGroupRoomTimeline(loaded, data?.replies),
    [loaded, data?.replies]
  )
  const readers = useMemo(() => {
    if (!group) {
      return []
    }
    const bySession = new Map<
      string,
      Pick<Turn, 'sessionId' | 'agent'> & { operationIds: string[] }
    >()
    for (const member of group.members) {
      const bot = bots.find((bot) => bot.id === member.botId && bot.hostId === group.hostId)
      if (bot) {
        bySession.set(member.sessionId, {
          sessionId: member.sessionId,
          agent: bot.agent,
          operationIds: []
        })
      }
    }
    for (const message of messages) {
      for (const turn of message.turns) {
        if (!turn.revoked && !turn.frozenItems && turn.error === undefined) {
          const operationIds = bySession.get(turn.sessionId)?.operationIds ?? []
          operationIds.push(turn.operationId)
          bySession.set(turn.sessionId, {
            sessionId: turn.sessionId,
            agent: turn.agent,
            operationIds
          })
        }
      }
    }
    return [...bySession.values()]
  }, [group, bots, messages])
  const { room, mentionNames, recipientId } = useBotGroupComposerRoom(
    `bot-group:${roomId}`,
    group,
    bots,
    (group) => apply({ kind: 'group', group: botGroupRoom(group, threadId) })
  )
  const chosenId = group?.members.find((member) => member.botId === recipientId)?.sessionId
  const chosen = chosenId ? sessions.get(chosenId) : undefined
  usePublishBotGroupMemberLaunches(group, threadId, sessions)
  const composerRef = useRef<NativeChatComposerHandle>(null)
  const working =
    group?.members.some((member) => sessions.get(member.sessionId)?.isWorking) ?? false
  const [rows] = useState(() => new BotGroupTranscriptRows())
  const ownerRows = useMemo(
    () =>
      new Map(
        messages.flatMap((message): [string, NativeChatMessage][] =>
          message.author.kind === 'owner'
            ? [
                [
                  message.id,
                  {
                    id: message.id,
                    role: 'user',
                    blocks: botGroupOwnerMessageBlocks(message),
                    timestamp: message.createdAt,
                    source: 'transcript',
                    ...(message.automationRun ? { automationRun: message.automationRun } : {})
                  }
                ]
              ]
            : []
        )
      ),
    [messages]
  )
  const ownerRowList = useMemo(() => [...ownerRows.values()], [ownerRows])
  useBotGroupTranscriptRows(rows, 'room', ownerRowList)
  const follow = useBotTranscriptFollow({
    messageCopyText: rows.messageCopyText,
    itemCount: messages.reduce(
      (count, message) =>
        count +
        1 +
        message.turns.length +
        (message.remoteAsks?.filter((ask) => ask.reply).length ?? 0),
      0
    ),
    isWorking: working,
    isVisible
  })
  const roomLinkContext = roomContext?.fileLinkContext ?? null
  const linkContextFor = useBotGroupLinkContextFor(fileContexts, roomLinkContext)
  const surface = useNativeChatSurface({
    tabId,
    sessionId: `bot-group:${roomId}`,
    isVisible,
    isFocusedGroup,
    composerRef,
    transcriptRef: follow.transcriptRef,
    fileLinkContext: roomLinkContext,
    composerReady: Boolean(group) && !threadId,
    conversationShown: messages.length > 0,
    menu: {
      showTerminalPaneActions: false,
      fileLinkContext: linkContextFor
    },
    sessionHistory: 'workspace'
  })
  const { onLinkClick } = surface
  const roomLinks = useMemo<BotGroupRoomLinks>(
    () => ({ onLinkClick, request: surface.requestLinkActions, rootRef: surface.rootRef }),
    [onLinkClick, surface.requestLinkActions, surface.rootRef]
  )
  const stop = useCallback(
    (botId?: string) => {
      if (!group) {
        return
      }
      void callBotRpc<{ results: { ok: boolean; refusal?: { message: string } }[] }>(
        group,
        'bots.groups.stop',
        { groupId: group.id, botId, threadId }
      )
        .then(({ results }) => {
          for (const result of results) {
            if (!result.ok) {
              toast.error(
                result.refusal?.message ??
                  translate('bots.groups.stopCouldNotBeConfirmed', 'Stop could not be confirmed.')
              )
            }
          }
        })
        .catch((error: unknown) => toast.error(String(error)))
    },
    [group, threadId]
  )
  const reply = useCallback(
    (botId: string) => {
      if (!group) {
        return
      }
      const scope = `bot-group:${roomId}`
      writeNativeChatDraftCache(
        scope,
        botGroupReplyDraft(botId, readNativeChatDraftCache(scope), group, bots)
      )
      composerRef.current?.focus()
    },
    [roomId, group, bots]
  )
  const resumeCircuitBreaker = useCallback(
    async (message: BotGroupMessage) => {
      if (!group) {
        return
      }
      try {
        const { woken } = await callBotRpc<{ woken?: string[] }>(
          group,
          'squad.handoff.resetCircuitBreaker',
          {
            groupId: group.id,
            rootRequestId: message.rootRequestId ?? message.id,
            pausedMessageId: message.id
          }
        )
        if (woken?.length) {
          toast.success(`已继续，由 ${woken.join('、')} 接手`)
          return
        }
        toast.success('已解除自动交接限制，回复或 @成员 即可继续')
        composerRef.current?.focus()
      } catch (err: unknown) {
        toast.error(String(err))
        throw err
      }
    },
    [group]
  )

  const { jumpToLatest } = follow
  const onSent = useCallback(
    (message: BotGroupMessage) => {
      apply({ kind: 'sent', message })
      jumpToLatest()
    },
    [apply, jumpToLatest]
  )
  const transport = useBotGroupComposerTransport({
    roomId,
    threadId,
    group,
    chosen,
    onSent,
    onError: setError
  })
  return (
    <NativeChatPaneFileDropSurface className="relative flex h-full min-h-0 min-w-0 w-full">
      <NativeChatSurface
        surface={surface}
        working={working}
        data-bot-group={group?.id}
        data-native-chat-read-only={threadId ? '' : undefined}
      >
        {group
          ? readers.map((turn) => (
              <BotGroupSessionReader
                key={turn.sessionId}
                target={botTarget(group)}
                turn={turn}
                visible={isVisible}
                report={report}
              />
            ))
          : null}
        {group ? (
          <BotGroupHeaderBar roomName={roomName ?? group.name} boundBranch={boundBranch} />
        ) : null}
        <NativeChatDockTranscript>
          <NativeChatMentionNamesContext.Provider value={mentionNames}>
            <NativeChatTranscriptViewport
              scrollRef={follow.scrollRef}
              scrollerProps={follow.scrollerProps}
              toolRunScroll={follow.toolRunScroll}
              forwardedGesture={follow.forwardedGesture}
              showJump={follow.showJump}
              onJump={follow.jumpToLatest}
              overlays={<NativeChatSurfaceFindBar surface={surface} isVisible={isVisible} />}
            >
              <BotGroupTranscriptContent
                roomContext={roomContext}
                tabId={tabId}
                isVisible={isVisible}
                contentRef={follow.contentRef}
                hasEarlier={Boolean(data?.hasEarlier)}
                loadEarlier={loadEarlier}
                isLoaded={Boolean(data)}
                hostId={data?.group.hostId}
                groupId={data?.group.id}
                groupName={group?.name}
                threadId={threadId}
                messages={messages}
                ownerRows={ownerRows}
                fileContexts={fileContexts}
                roomLinks={roomLinks}
                roomRows={rows}
                sessions={sessions}
                onScrollMessageToTop={follow.scrollMessageToTop}
                onResumeCircuitBreaker={threadId ? undefined : resumeCircuitBreaker}
                onStop={stop}
                onReply={threadId ? undefined : reply}
              />
            </NativeChatTranscriptViewport>
          </NativeChatMentionNamesContext.Provider>
        </NativeChatDockTranscript>
        <NativeChatDock active={isVisible}>
          {group ? <BotGroupApprovalDock group={group} sessions={sessions} /> : null}
          {group && !threadId ? (
            <BotGroupItemAskDock
              group={group}
              hidden={[...sessions.values()].some((session) => session.prompts.length > 0)}
            />
          ) : null}
          {placeGroup && threadId ? (
            <BotGroupOldThreadNote group={placeGroup} />
          ) : (
            <NativeChatComposer
              ref={composerRef}
              terminalTabId={tabId}
              paneKey={`bot-group:${roomId}`}
              draftScopeKey={`bot-group:${roomId}`}
              targetPtyId={null}
              agent={readers.find((reader) => reader.sessionId === chosenId)?.agent ?? 'claude'}
              structuredTransport={transport}
              room={room}
              isWorking={working}
              canSend={Boolean(group)}
              onStop={() => stop()}
              notices={error ? [{ key: 'bot-group-error', kind: 'error', text: error }] : []}
            />
          )}
        </NativeChatDock>
      </NativeChatSurface>
    </NativeChatPaneFileDropSurface>
  )
}
