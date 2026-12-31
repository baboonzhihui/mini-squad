// What the owner's message to the manager is when it opens with `/`: a compaction, one of the engine's
// own commands, a skill, or plain words.
import type { AgentSessionSlashCommand } from '../../shared/agent-session/agent-session-wire'
import { agentSessionCompactCommandArgument } from '../../shared/agent-session/conversation-context/agent-session-conversation-command'
import { agentSessionSendBodyFingerprint } from '../../shared/agent-session/requests/structured-agent-session-send-mutation'
import { SQUAD_MANAGER_UNSUPPORTED_COMMANDS } from '../../shared/bots/squad-manager-commands'
import type { Delivered } from '../bots/bot-chat-delivery'
import type { StructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-host'
import { structuredAgentSessionCompactBody } from '../native-chat/agent-session-wire/operations/structured-agent-session-command-turn'
import { mintAgentSessionOperationId } from '../runtime/orchestration/mailbox/structured-pointer/structured-pointer-operation-id'
import { sendAgentTurn } from '../runtime/orchestration/turn-delivery/send-agent-turn'

/** The instructions of a `/compact`, empty when bare; null when the message is anything else. An
 *  image needs the agent to look at it, so that stays a message. */
export function squadManagerCompaction(text: string, images: number): string | null {
  return images > 0 ? null : agentSessionCompactCommandArgument(text.trimStart())
}

/** `command`: the engine runs it alone. `skill`: it leads the turn, so the engine loads it, and the
 *  live context follows. `words`: the turn quotes it, as any message. */
export function squadManagerTurnKind(
  text: string,
  reported: readonly AgentSessionSlashCommand[] | undefined
): 'command' | 'skill' | 'words' {
  const name = /^\/([^\s/]+)(?:\s|$)/u.exec(text)?.[1]?.toLowerCase()
  if (!name || SQUAD_MANAGER_UNSUPPORTED_COMMANDS.has(name)) {
    return 'words'
  }
  const entry = reported?.find((command) => command.name.toLowerCase() === name)
  if (!entry) {
    // An engine that has not said what it has may still know the name.
    return reported ? 'words' : 'skill'
  }
  return entry.kind === 'command' && entry.builtin ? 'command' : 'skill'
}

/** Compacts the manager's session as a turn of its own, whose end says how it went. */
export async function sendSquadManagerCompaction(
  host: StructuredAgentSessionHost,
  sessionId: string,
  instructions: string
): Promise<Delivered> {
  const body = structuredAgentSessionCompactBody(instructions || undefined)
  const outcome = await sendAgentTurn({
    kind: 'structured-session',
    host,
    sessionId,
    callerKey: 'squad-manager',
    turn: {
      body,
      operationId: mintAgentSessionOperationId(Date.now()),
      expectedRuntimeFence: host.deps.store.requireWritableRecord(sessionId).lease.runtimeFence,
      delivery: 'queue'
    }
  })
  return { sessionId, outcome, fingerprint: agentSessionSendBodyFingerprint(sessionId, body) }
}
