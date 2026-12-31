// What a member's own chat shows for a room turn: the words that woke it, not the prompt around them.
// Reads what `botGroupTurnBody` writes; anything else, an older format included, shows as it is.
import type { NativeChatMessage } from '../native-chat/native-chat-types'

const ROOM_PROMPT_START =
  /^(?:This room is bound to the local project |You are responding in the shared group )/u
// The history between the tags is one JSON line, so a quoted tag never has a real newline beside it.
const HISTORY = /\n<quoted_room_history>\n([^\n]*)\n<\/quoted_room_history>\n\n/u
const MENTIONED = /^(.+) mentioned you with @.+ in its reply, asking you to take a turn\.\n\n/u
const INSTRUCTION = /^[^\n]+ \(room message [^\n]+\):\n([\s\S]*)$/u

const OWNER_POST = /^Original human instruction \(room message [^)\s]+\):\n/u
const FOLLOW_UP =
  /^(?:Every to-do for the request below is closed[^\n]*|Your last message here asked your owner[^\n]*\n[^\n]*\n[^\n]*)\n\n/u

function roomParts(prompt: string) {
  const history = ROOM_PROMPT_START.test(prompt) ? HISTORY.exec(prompt) : null
  return history
    ? { history: history[1], rest: prompt.slice(history.index + history[0].length) }
    : null
}

/** Memory needs the original post even when another member handed the turn off. */
export function botGroupOwnerWords(prompt: string): string {
  const parts = roomParts(prompt.replace(/^This thread is titled [^\n]*\n/u, ''))
  if (!parts) {
    return prompt
  }
  const { rest } = parts
  const intro = MENTIONED.exec(rest) ?? FOLLOW_UP.exec(rest)
  const post = rest.slice(intro?.[0].length ?? 0)
  const header = OWNER_POST.exec(post)
  return header ? post.slice(header[0].length) : prompt
}

export type BotGroupRoomPost = {
  /** The member whose reply handed this turn off; absent on a post in the room. */
  from?: string
  text: string
}

function lastReplyBy(history: string, name: string): string | null {
  let lines: unknown
  try {
    lines = JSON.parse(history)
  } catch {
    return null
  }
  if (!Array.isArray(lines)) {
    return null
  }
  for (const line of lines.toReversed()) {
    if (
      line?.author?.kind === 'bot' &&
      line.author.name === name &&
      typeof line.text === 'string'
    ) {
      return line.text
    }
  }
  return null
}

export function botGroupRoomPostOfPrompt(prompt: string): BotGroupRoomPost | null {
  const parts = roomParts(prompt)
  if (!parts) {
    return null
  }
  const { history, rest } = parts
  const mentioned = MENTIONED.exec(rest)
  const instruction = INSTRUCTION.exec(mentioned ? rest.slice(mentioned[0].length) : rest)
  if (!instruction) {
    return null
  }
  return mentioned
    ? { from: mentioned[1], text: lastReplyBy(history, mentioned[1]) ?? instruction[1] }
    : { text: instruction[1] }
}

/** A room turn's prompt in a member's own chat reads as the post that woke it. */
export function withBotGroupRoomPost(message: NativeChatMessage | null): NativeChatMessage | null {
  if (message?.role !== 'user') {
    return message
  }
  const blocks = message.blocks.map((block) => {
    const post = block.type === 'text' ? botGroupRoomPostOfPrompt(block.text) : null
    return post
      ? { type: 'text' as const, text: post.from ? `**${post.from}**\n\n${post.text}` : post.text }
      : block
  })
  return { ...message, blocks }
}
