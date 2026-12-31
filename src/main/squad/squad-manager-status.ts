// Whether the manager can answer here, and on which engine.
import type { BotAgent } from '../../shared/bot-types'
import type { SquadManagerStatus } from '../../shared/bots/squad-manager'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import {
  SQUAD_MANAGER_SYSTEM_ROLE,
  resolveSquadManagerEngines,
  squadManagerUnavailableMessage
} from './squad-manager-session'
import { squadRolesToBots } from './squad-roles-to-bots'

export async function readSquadManagerStatus(
  runtime: OrcaRuntimeService
): Promise<SquadManagerStatus> {
  const botsEnabled = runtime.bots.enabled()
  const engines = await resolveSquadManagerEngines(runtime).catch(() => ({
    agents: [] as BotAgent[],
    defaultAgent: null,
    unavailable: {}
  }))
  const converted = await squadRolesToBots(runtime).catch(() => null)
  // Bots deleted since are not news any more.
  const names = new Set(runtime.bots.list().map((bot) => bot.name))
  const created = converted?.created.filter((name) => names.has(name)) ?? []
  const templatesConverted =
    converted && (created.length > 0 || converted.kept.length > 0)
      ? { ...converted, created }
      : null
  const existing = runtime.bots.systemBot(SQUAD_MANAGER_SYSTEM_ROLE)
  const available = botsEnabled && engines.agents.length > 0
  const reason: SquadManagerStatus['reason'] = !botsEnabled
    ? 'bots_disabled'
    : engines.agents.length === 0
      ? 'no_engine'
      : null
  const engine =
    existing?.agent && engines.agents.includes(existing.agent)
      ? existing.agent
      : engines.defaultAgent
  return {
    available,
    reason,
    message: available ? null : squadManagerUnavailableMessage(reason, botsEnabled),
    engine: engine ?? null,
    ...(existing?.agent === engine && existing.launch ? { launch: existing.launch } : {}),
    agents: engines.agents,
    defaultAgent: engines.defaultAgent,
    unavailable: engines.unavailable,
    sessionId: existing?.chatSessionId ?? null,
    folderWorkspaceId: existing?.folderWorkspaceId ?? null,
    ...(templatesConverted ? { templatesConverted } : {})
  }
}
