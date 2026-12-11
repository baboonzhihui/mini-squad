// The agents a bot can run on; its own module so the record and share schemas both read it.
import type { NativeChatAgent } from '../agent-launch/permissions/agent-chat-permission-support'

/** Native-chat agents a bot cannot run on yet; each waits on a live check of its preamble delivery. */
export const BOT_HELD_BACK_AGENTS = [] as const

/** Bots run in a native chat; restricted to mini-squad's 5 supported CLI coding agent families. */
export const BOT_AGENTS = [
  'claude',
  'codex',
  'antigravity',
  'opencode',
  'opencode2',
  'cursor'
] as const satisfies readonly Exclude<NativeChatAgent, (typeof BOT_HELD_BACK_AGENTS)[number]>[]
