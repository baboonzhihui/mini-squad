import { runtimeTargetEnvironmentId } from '@/runtime/rpc/targets/runtime-client-target'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import type { TuiAgent } from '../../../../../shared/agent-launch/catalog/tui-agent'
import {
  AI_PROVIDERS,
  aiProviderOfUsage,
  type AiProviderUsage
} from '../../../../../shared/ai-providers/ai-provider-catalog'
import { CODEX_TERMINAL_SERVER_ISOLATION_SETTINGS_TARGET_ID } from '../navigation/settings-navigation-types'
import { getAgentSettingsRowId } from '../agents/agent-settings-navigation'

export const AI_PROVIDERS_SETTINGS_SECTION_ID = 'ai-providers'
export const CODEX_HISTORY_SHARING_SETTING_ID = 'agents-codex-history-sharing'
export const CLAUDE_OPTIONS_SETTING_ID = 'agents-claude-options'

/** Settings › AI providers › one provider's page, on the host it was opened for (null: this computer). */
export type AiProviderSubPage = { id: TuiAgent; host: string | null }

const ACCOUNT_SECTION_USAGE: Readonly<Record<string, AiProviderUsage>> = {
  'accounts-claude': 'claude',
  'accounts-codex': 'codex',
  'accounts-antigravity': 'antigravity',
  'accounts-gemini': 'gemini',
  'accounts-grok': 'grok',
  'accounts-opencode-go': 'opencode-go',
  'accounts-minimax': 'minimax',
  'accounts-cursor': 'cursor',
  'accounts-copilot': 'copilot',
  'accounts-zcode': 'zcode',
  'accounts-deepseek': 'deepseek'
}

const PROVIDER_BY_SETTING: Readonly<Record<string, TuiAgent>> = {
  [CODEX_TERMINAL_SERVER_ISOLATION_SETTINGS_TARGET_ID]: 'codex',
  [CODEX_HISTORY_SHARING_SETTING_ID]: 'codex',
  [CLAUDE_OPTIONS_SETTING_ID]: 'claude'
}

export function aiProviderUsageTargetId(id: TuiAgent): string {
  return `ai-provider-usage-${id}`
}

/** The provider whose page holds a settings target; null when the target is on the overview. */
function aiProviderOfSettingsTarget(targetId: string | null | undefined): TuiAgent | null {
  if (!targetId) {
    return null
  }
  const usage = ACCOUNT_SECTION_USAGE[targetId]
  if (usage) {
    return aiProviderOfUsage(usage)?.id ?? null
  }
  return (
    PROVIDER_BY_SETTING[targetId] ??
    AI_PROVIDERS.find(
      (provider) =>
        targetId === aiProviderUsageTargetId(provider.id) ||
        provider.agents.some((agent) => targetId === getAgentSettingsRowId(agent))
    )?.id ??
    null
  )
}

/** The provider page a settings target opens on `host`; null for the overview. */
export function aiProviderSubPageFor(
  targetId: string | null | undefined,
  host: RuntimeClientTarget
): AiProviderSubPage | null {
  const id = aiProviderOfSettingsTarget(targetId)
  return id ? { id, host: runtimeTargetEnvironmentId(host) } : null
}
