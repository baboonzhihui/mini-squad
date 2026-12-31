import { useEffect, useMemo, useState } from 'react'
import type {
  AgentSessionCommandsResult,
  AgentSessionSlashCommand
} from '../../../../shared/agent-session/agent-session-wire'
import { createSettledAgentSessionCommandMenu } from '../../../../shared/agent-session/requests/agent-session-command-menu-query'
import { SQUAD_MANAGER_UNSUPPORTED_COMMANDS } from '../../../../shared/bots/squad-manager-commands'
import type { BotAgent } from '../../../../shared/bot-types'
import { isNativeChatSkillForAgent } from '../../../../shared/native-chat/input/commands/native-chat-skill-visibility'
import type { SkillDiscoveryResult } from '../../../../shared/skills/discovery/skills'
import { ownBotHost } from '@/lib/bot-hosts'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { callStructuredAgentSession } from '@/runtime/native-chat/requests/structured-agent-session-call'
import type { NativeChatStructuredComposerTransport } from '../native-chat/composer/submit/native-chat-structured-composer-transport'

type CommandTransport = Pick<
  NativeChatStructuredComposerTransport,
  | 'conversationCommands'
  | 'hiddenCommands'
  | 'sessionCommands'
  | 'setCommandsMenuOpen'
  | 'commandsChecking'
  | 'dispatchCommand'
>

async function readCommands(
  agent: BotAgent,
  sessionId: string | null
): Promise<AgentSessionCommandsResult> {
  if (sessionId !== null) {
    return callStructuredAgentSession<AgentSessionCommandsResult>(
      ownBotHost().target,
      'agentSession.commands',
      { sessionId }
    )
  }
  const found = await callRuntimeRpc<SkillDiscoveryResult>(
    ownBotHost().target,
    'skills.discover',
    {}
  )
  return {
    commands: found.skills
      .filter((skill) => isNativeChatSkillForAgent(agent, skill, found))
      .map(({ name, description }) => ({
        name,
        kind: 'skill' as const,
        ...(description ? { description } : {})
      }))
  }
}

/** The manager's `/` menu: `/compact`, and what its engine's session says it can run; before its
 *  first message, the skills that engine finds on this computer. */
export function useSquadManagerCommands(
  agent: BotAgent | null,
  sessionId: string | null
): CommandTransport {
  const [open, setOpen] = useState(false)
  const [read, setRead] = useState<{
    key: string
    commands: readonly AgentSessionSlashCommand[] | undefined
  } | null>(null)
  const key = `${agent}:${sessionId}`
  const menu = useMemo(
    () =>
      agent === null
        ? null
        : createSettledAgentSessionCommandMenu(
            () => readCommands(agent, sessionId),
            ({ commands }) => setRead({ key, commands })
          ),
    [agent, sessionId, key]
  )
  useEffect(() => () => menu?.dispose(), [menu])
  useEffect(() => menu?.setOpen(open), [menu, open])
  const current = read?.key === key ? read : null
  return {
    conversationCommands: ['compact'],
    hiddenCommands: SQUAD_MANAGER_UNSUPPORTED_COMMANDS,
    sessionCommands: current?.commands,
    setCommandsMenuOpen: setOpen,
    commandsChecking: open && menu !== null && current === null,
    // Its host tells commands, skills and words apart, so all but the refused ones go as messages.
    dispatchCommand: async (text) => {
      const name = /^\/([^\s/]+)(?:\s|$)/u.exec(text)?.[1]?.toLowerCase()
      return name && SQUAD_MANAGER_UNSUPPORTED_COMMANDS.has(name)
        ? {
            handled: true,
            accepted: false,
            error: `这里不能用 /${name}，换引擎和模型请点输入框下面的名称`
          }
        : { handled: false, accepted: false, error: null }
    }
  }
}
