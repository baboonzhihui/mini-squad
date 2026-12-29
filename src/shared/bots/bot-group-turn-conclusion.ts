// What a group bubble keeps of a member's turn: its conclusion, or while it runs only the newest
// words. The whole run stays in the member's own chat. Desktop and phone share this rule.
import {
  isBackgroundTaskBlock,
  type NativeChatBlock,
  type NativeChatMessage
} from '../native-chat/native-chat-types'
import type { NativeChatResolvedPrompt } from '../native-chat/input/questions/native-chat-resolution-receipt'
import {
  nativeChatTurnFold,
  nativeChatTurnFoldRow
} from '../native-chat/transcript/folding/native-chat-turn-fold'
import { withoutSubagentGroupTwins } from '../native-chat/transcript/subagents/native-chat-subagent-summary'
import {
  isGeneratedImageOperation,
  isImageOperation
} from '../native-chat/transcript/images/native-chat-generated-image'
import { splitSquadHandoff } from '../squad/handoff-protocol'

function isGroupBlock(block: NativeChatBlock): boolean {
  return block.type === 'text' || block.type === 'image-ref'
}

/** A picture the member looked at, not one it made or shows. */
const isImageLook = (message: NativeChatMessage): boolean =>
  message.blocks.some((block) => isImageOperation(block) && !isGeneratedImageOperation(block))

/** A reply that shows an image or hands work off is a result even when more words follow it. */
function carriesResult(message: NativeChatMessage): boolean {
  return (
    !isImageLook(message) &&
    message.blocks.some(
      (block) =>
        block.type === 'image-ref' ||
        (block.type === 'text' && splitSquadHandoff(block.text) !== null)
    )
  )
}

/** A row without its thinking and tool traces; null when nothing else is left. */
function withoutTraces(message: NativeChatMessage): NativeChatMessage | null {
  if (message.botItemNote) {
    return message
  }
  // A background command's result is a trace too: without its block only raw output would be left.
  if (
    message.role === 'reasoning' ||
    message.role === 'tool' ||
    isImageLook(message) ||
    message.blocks.some(isBackgroundTaskBlock)
  ) {
    return null
  }
  const blocks = withoutSubagentGroupTwins(message.blocks).filter(isGroupBlock)
  if (blocks.length === 0) {
    return null
  }
  return blocks.length === message.blocks.length ? message : { ...message, blocks }
}

/** `messages` are one turn's rows with their tool calls: the chat's fold reads the calls to tell
 *  progress notes from the answer. A chat also keeps replies that no call separates (an agent waiting
 *  on a command); a group keeps the last. Cards, prompts, failures and notices stay. `hides`: a
 *  drawn part is left out, so there is more to open. `running`: what it said first stays too, so its
 *  owner can still see what it understood. */
export function botGroupTurnConclusion(
  messages: readonly NativeChatMessage[],
  turnKey: string,
  receipts?: ReadonlyMap<string, NativeChatResolvedPrompt>,
  running = false
): { shown: NativeChatMessage[]; hides: boolean } {
  const rows = messages.map((message) =>
    nativeChatTurnFoldRow(message, turnKey, receipts?.get(message.id), true)
  )
  const { foldedRows } = nativeChatTurnFold({
    rows,
    settledTurnKeys: new Set([turnKey]),
    expandedTurnKeys: new Set()
  })
  const last = rows.findLastIndex(
    (row, index) => row.replyEnd !== undefined && !row.quietMarker && !foldedRows.has(index)
  )
  const first = running
    ? rows.findIndex((row) => row.replyEnd !== undefined && !row.quietMarker)
    : -1
  let hides = false
  const shown = messages.flatMap((message, index) => {
    const row = rows[index]!
    const superseded =
      row.replyEnd !== undefined && !row.quietMarker && index < last && !carriesResult(message)
    const kept =
      receipts?.has(message.id) || index === first || !(foldedRows.has(index) || superseded)
        ? withoutTraces(message)
        : null
    hides ||= kept !== message && row.draws
    return kept ?? []
  })
  return { shown, hides }
}
