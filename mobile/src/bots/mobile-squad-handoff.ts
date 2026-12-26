import type { NativeChatMessage } from '../../../src/shared/native-chat/native-chat-types'
import {
  splitSquadHandoff,
  type SquadHandoffPayload
} from '../../../src/shared/squad/handoff-protocol'

/** Extracts the first 6-field Squad handoff block so the card shows its fields once. */
export function withoutHandoffBlock(messages: NativeChatMessage[]): {
  shown: NativeChatMessage[]
  handoffPayload: SquadHandoffPayload | null
} {
  for (let index = 0; index < messages.length; index += 1) {
    const message = messages[index]
    if (message.role !== 'assistant') {
      continue
    }
    for (let at = 0; at < message.blocks.length; at += 1) {
      const block = message.blocks[at]
      if (block.type !== 'text') {
        continue
      }
      const split = splitSquadHandoff(block.text)
      if (!split) {
        continue
      }
      // Use slice instead of toSpliced for Hermes/older WebView compatibility.
      const blocks = [
        ...message.blocks.slice(0, at),
        ...(split.rest ? [{ type: 'text' as const, text: split.rest }] : []),
        ...message.blocks.slice(at + 1)
      ]
      const kept = blocks.length > 0 ? [{ ...message, blocks }] : []
      return {
        shown: [...messages.slice(0, index), ...kept, ...messages.slice(index + 1)],
        handoffPayload: split.payload
      }
    }
  }
  return { shown: messages, handoffPayload: null }
}
