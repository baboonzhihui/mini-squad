import type { AgentHookInstallStatus } from '../../../shared/agent-hook-listener/configuration/agent-hook-types'
import type { HookInstallAgent } from '../../../shared/telemetry/schemas/telemetry-daemon-event-schemas'
import type { AgentLaunchProfileSettings } from '../../../shared/agent-launch/choices/tui-agent-launch-defaults'
import { antigravityHookService } from '../../antigravity/hook-service'
import { claudeHookService } from '../../claude/hook-service'
import { codexHookService } from '../../codex/hooks/installation/hook-service'
import { copilotHookService } from '../../copilot/hook-service'
import { cursorHookService } from '../../cursor/hook-service'
import { grokHookService } from '../../grok/hook-service'
import { hermesHookService } from '../../hermes/hook-service'
import { kimiHookService } from '../../kimi/hook-service'
import { zcodeHookService } from '../../zcode/hook-service'

export type ManagedAgentHookInstallOptions = {
  userInitiated?: boolean
  cliVersion?: string
  /** Re-checked by installers that await before writing, so a mid-install disable wins. */
  shouldContinue?: () => boolean
  /** The agents' launch settings, for an agent whose Arguments pick where it runs. */
  launchSettings?: AgentLaunchProfileSettings
}
export type ManagedAgentHookInstaller = readonly [
  HookInstallAgent,
  (
    options?: ManagedAgentHookInstallOptions
  ) => AgentHookInstallStatus | Promise<AgentHookInstallStatus>
]
export type ManagedAgentHookScriptRefresher = readonly [HookInstallAgent, () => Promise<void>]
export type ManagedAgentHookRemover = readonly [
  HookInstallAgent,
  (
    options?: Pick<ManagedAgentHookInstallOptions, 'launchSettings'>
  ) => AgentHookInstallStatus | Promise<AgentHookInstallStatus>
]
export type ManagedAgentHookAsyncRemover = readonly [
  HookInstallAgent,
  () => Promise<AgentHookInstallStatus>
]
export type ManagedAgentHookStatusReader = readonly [
  HookInstallAgent,
  () => AgentHookInstallStatus | Promise<AgentHookInstallStatus>
]

export const MANAGED_AGENT_HOOK_INSTALLERS: readonly ManagedAgentHookInstaller[] = [
  ['claude', (options) => claudeHookService.install({ claudeVersion: options?.cliVersion })],
  ['codex', () => codexHookService.reconcileHooks()],
  ['antigravity', (options) => antigravityHookService.install(options)],
  ['cursor', () => cursorHookService.install()],
  ['grok', (options) => grokHookService.install(options)],
  ['copilot', () => copilotHookService.install()],
  ['hermes', (options) => hermesHookService.install(options)],
  ['kimi', () => kimiHookService.install()],
  ['zcode', () => zcodeHookService.install()]
]

// Refresh shared launchers even after CLI removal; Hermes manages provider-native plugins separately.
export const MANAGED_AGENT_HOOK_SCRIPT_REFRESHERS: readonly ManagedAgentHookScriptRefresher[] = [
  ['claude', () => claudeHookService.refreshManagedScripts()],
  ['codex', () => codexHookService.refreshManagedScripts()],
  ['antigravity', () => antigravityHookService.refreshManagedScripts()],
  ['cursor', () => cursorHookService.refreshManagedScripts()],
  ['grok', () => grokHookService.refreshManagedScripts()],
  ['copilot', () => copilotHookService.refreshManagedScripts()],
  ['kimi', () => kimiHookService.refreshManagedScripts()],
  ['zcode', () => zcodeHookService.refreshManagedScripts()]
]

export const MANAGED_AGENT_HOOK_REMOVERS: readonly ManagedAgentHookRemover[] = [
  ['claude', () => claudeHookService.remove()],
  ['codex', () => codexHookService.remove()],
  ['antigravity', () => antigravityHookService.remove()],
  ['cursor', () => cursorHookService.remove()],
  ['grok', () => grokHookService.remove()],
  ['copilot', () => copilotHookService.remove()],
  ['hermes', (options) => hermesHookService.remove(options)],
  ['kimi', () => kimiHookService.remove()],
  ['zcode', () => zcodeHookService.remove()]
]

export const MANAGED_AGENT_HOOK_ASYNC_REMOVERS: readonly ManagedAgentHookAsyncRemover[] = [
  ['grok', () => grokHookService.removeAsync()]
]

export const MANAGED_AGENT_HOOK_STATUS_READERS: readonly ManagedAgentHookStatusReader[] = [
  ['claude', () => claudeHookService.getStatus()],
  ['codex', () => codexHookService.getStatus()],
  ['antigravity', () => antigravityHookService.getStatus()],
  ['cursor', () => cursorHookService.getStatus()],
  ['grok', () => grokHookService.getStatus()],
  ['copilot', () => copilotHookService.getStatus()],
  ['hermes', () => hermesHookService.getStatus()],
  ['kimi', () => kimiHookService.getStatus()],
  ['zcode', () => zcodeHookService.getStatus()]
]
