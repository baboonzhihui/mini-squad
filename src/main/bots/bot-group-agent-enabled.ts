import { tuiAgentDisplayName } from '../../shared/agent-launch/catalog/tui-agent-display-names'
import {
  isTuiAgentEnabled,
  normalizeDisabledTuiAgents
} from '../../shared/agent-launch/catalog/tui-agent-selection'
import type { BotAgent } from '../../shared/bot-types'
import { BotFailureError } from '../../shared/bots/bot-failure-copy'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'

export function disabledTuiAgentsOf(
  runtime: Partial<Pick<OrcaRuntimeService, 'requireStore'>>
): readonly string[] {
  return normalizeDisabledTuiAgents(runtime.requireStore?.().getSettings().disabledTuiAgents)
}

export function isBotAgentEnabled(
  runtime: Partial<Pick<OrcaRuntimeService, 'requireStore'>>,
  agent: BotAgent
): boolean {
  return isTuiAgentEnabled(agent, disabledTuiAgentsOf(runtime))
}

export function groupBotAgentDisabledError(agent: BotAgent): BotFailureError {
  return new BotFailureError('groupBotAgentDisabled', {
    agent: tuiAgentDisplayName(agent) ?? agent
  })
}

export function assertGroupBotAgentEnabled(
  runtime: Partial<Pick<OrcaRuntimeService, 'requireStore'>>,
  agent: BotAgent
): void {
  if (!isBotAgentEnabled(runtime, agent)) {
    throw groupBotAgentDisabledError(agent)
  }
}

export function squadAgentDisabledMessage(agent: BotAgent): string {
  const name = tuiAgentDisplayName(agent) ?? agent
  return `引擎“${name}”未安装，请先在“设置 → AI 提供商”里安装，或换一个已安装的引擎`
}

export function assertSquadAgentEnabled(
  runtime: Partial<Pick<OrcaRuntimeService, 'requireStore'>>,
  agent: BotAgent
): void {
  if (!isBotAgentEnabled(runtime, agent)) {
    throw new Error(squadAgentDisabledMessage(agent))
  }
}
