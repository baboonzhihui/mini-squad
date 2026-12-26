import { useMemo } from 'react'
import type { AgentJournalRenderItem } from '../../../../shared/agent-session/journal/agent-session-journal-types'
import {
  withBotGroupTurnAnswer,
  type BotGroupTurn as Turn
} from '../../../../shared/bots/bot-group'
import type { BotGroupSession } from './BotGroupSessionReader'
import type { NativeChatTurnStatus } from '../../../../shared/native-chat/transcript/turns/native-chat-turn-status'
import type {
  NativeChatBlock,
  NativeChatMessage
} from '../../../../shared/native-chat/native-chat-types'
import { createNativeChatMessageListProjection } from '../native-chat/conversation/projection/native-chat-message-list-projection'
import { desktopStructuredTranscript } from '../native-chat/conversation/projection/structured-agent-session-message-projection'
import { buildNativeChatTranscriptSlots } from '../native-chat/conversation/slots/native-chat-transcript-slots'
import { useNativeChatSubagentScope } from '../native-chat/subagents/use-native-chat-subagent-scope'
import {
  noteNativeChatSubagentParent,
  openNativeChatSubagent,
  useNativeChatOpenSubagent,
  type NativeChatSubagentView
} from '../native-chat/subagents/native-chat-open-subagent'
import {
  splitSquadHandoff,
  type SquadHandoffPayload
} from '../../../../shared/squad/handoff-protocol'

export const EMPTY_EXPANDED_KEYS = new Set<string>()

function isVisibleGroupBlock(block: NativeChatBlock): boolean {
  return block.type === 'text' || block.type === 'image-ref'
}

/** Hide internal thinking/tool execution traces in group chat, keeping dialogue and actionable notices. */
function filterGroupDialogueMessages(messages: readonly NativeChatMessage[]): NativeChatMessage[] {
  const visible: NativeChatMessage[] = []
  for (const message of messages) {
    // A background command's result is a trace too: without its block only raw output would be left.
    if (
      message.role === 'reasoning' ||
      message.role === 'tool' ||
      message.blocks.some((block) => block.type === 'background-task')
    ) {
      continue
    }
    if (message.botItemNote) {
      visible.push(message)
      continue
    }
    const blocks = message.blocks.filter(isVisibleGroupBlock)
    if (blocks.length > 0) {
      visible.push(blocks.length === message.blocks.length ? message : { ...message, blocks })
    }
  }
  return visible
}

/** The dialogue with its hand-off block taken out for the card, so its fields show once. */
function withoutHandoffBlock(messages: NativeChatMessage[]): {
  shown: NativeChatMessage[]
  handoffPayload: SquadHandoffPayload | null
} {
  for (const [index, message] of messages.entries()) {
    for (const [at, block] of message.blocks.entries()) {
      const split =
        message.role === 'assistant' && block.type === 'text' ? splitSquadHandoff(block.text) : null
      if (split) {
        const blocks = message.blocks.toSpliced(
          at,
          1,
          ...(split.rest ? [{ type: 'text' as const, text: split.rest }] : [])
        )
        const kept = blocks.length > 0 ? [{ ...message, blocks }] : []
        return { shown: messages.toSpliced(index, 1, ...kept), handoffPayload: split.payload }
      }
    }
  }
  return { shown: messages, handoffPayload: null }
}

export function useBotGroupTurnTranscript({
  turn,
  items,
  session,
  submissions,
  working,
  status
}: {
  turn: Turn
  items: AgentJournalRenderItem[]
  session: BotGroupSession | undefined
  submissions: BotGroupSession['submissions']
  working: boolean
  status: NativeChatTurnStatus
}) {
  const projection = useMemo(() => desktopStructuredTranscript.transcript(items), [items])
  const project = useMemo(() => createNativeChatMessageListProjection(), [])
  const projected = useMemo(
    () => project(projection.messages, { items, submissions }),
    [project, projection.messages, items, submissions]
  )
  const messages = useMemo(
    () =>
      filterGroupDialogueMessages(
        withBotGroupTurnAnswer(
          projected.conversation.filter((message) => message.role !== 'user'),
          { operationId: turn.operationId, answer: turn.answer, reply: turn.reply }
        )
      ),
    [projected.conversation, turn.operationId, turn.answer, turn.reply]
  )
  const { shown, handoffPayload } = useMemo(() => withoutHandoffBlock(messages), [messages])
  // Each room turn opens its subagents in place, as a chat pane does, keyed to this turn.
  const subagentKey = `bot-group-turn:${turn.operationId}`
  const openId = useNativeChatOpenSubagent(subagentKey)?.agentId ?? null
  const subagentView = useMemo<NativeChatSubagentView>(
    () => ({
      agentId: openId,
      open: (agentId) => openNativeChatSubagent(subagentKey, agentId),
      noteParent: (parentId) =>
        openId === null ? undefined : noteNativeChatSubagentParent(subagentKey, openId, parentId)
    }),
    [openId, subagentKey]
  )
  const scope = useNativeChatSubagentScope({
    view: subagentView,
    conversation: shown,
    subagentRows: projected.subagentRows,
    roster: session?.subagentRoster,
    journalItems: items,
    journalSubmissions: submissions,
    latestTurn: undefined,
    isWorking: working
  })
  const subagentOpen = scope.agentId !== null
  const scopeMessages = scope.messages
  const subagentHeads = scope.heads
  const slots = useMemo(
    () =>
      buildNativeChatTranscriptSlots({
        messages: scopeMessages,
        // A subagent's own rows sit in no turn of the room's.
        turnKeys: scopeMessages.map(() => (subagentOpen ? undefined : turn.operationId)),
        liveTurnKey: working && !subagentOpen ? turn.operationId : undefined,
        receipts: projection.receipts,
        turnStatuses: {
          active: working && !subagentOpen ? status : null,
          completedByTurn: working || subagentOpen ? {} : { [turn.operationId]: status }
        },
        expandedTurnKeys: EMPTY_EXPANDED_KEYS,
        turnDiffs: new Map(),
        isWorking: scope.working,
        lifecycleWorking: scope.working,
        subagentHeads,
        botAnswers: true
      }),
    [
      scopeMessages,
      subagentOpen,
      turn.operationId,
      working,
      projection.receipts,
      status,
      scope.working,
      subagentHeads
    ]
  )
  // Hide subagent trace slots and turn-duration bars inside group chat bubbles.
  const rows = useMemo(
    () =>
      slots.flatMap((slot) => (slot.kind === 'message' ? [{ ...slot, status: undefined }] : [])),
    [slots]
  )
  return { messages, handoffPayload, subagentKey, openSubagent: scope.open, rows }
}
