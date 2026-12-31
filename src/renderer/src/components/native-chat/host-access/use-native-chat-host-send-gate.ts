import { useTranslate } from '@/i18n/use-translate'
import { structuredAgentLabel } from '@/lib/agent-session/launch/structured-agent-session-launch-label'
import type { AgentType } from '../../../../../shared/agent-status/contracts/agent-status-types'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import {
  useNativeChatHostPermissionGate,
  type NativeChatHostPermissionGate
} from './use-native-chat-host-permission-gate'
import type { NativeChatHostOutage } from './use-native-chat-host-outage'

/** What holds Send on the chat's host: its permission check, a stopped WSL distro, or its bot's pause. */
export function useNativeChatHostSendGate(
  target: RuntimeClientTarget,
  agent: AgentType,
  outage: NativeChatHostOutage | null,
  pausedReason: string | null = null
): NativeChatHostPermissionGate & { blockedByPause?: boolean } {
  const t = useTranslate()
  const permission = useNativeChatHostPermissionGate(target, agent, structuredAgentLabel(agent))
  const reason =
    outage?.kind === 'stopped'
      ? t('components.native-chat.hostOutage.startToSend', 'Start {{distro}} to send.', {
          distro: outage.hostLabel
        })
      : pausedReason
  if (permission.sendBlockedReason !== null || reason === null) {
    return permission
  }
  return {
    ...permission,
    sendBlockedReason: reason,
    blockedByPause: outage?.kind !== 'stopped'
  }
}
