// Engine detection and hidden system bot lifecycle for the Squad manager session.
import { join } from 'node:path'
import type { Bot, BotAgent } from '../../shared/bot-types'
import { BOT_AGENTS } from '../../shared/bot-types'
import type { BotLaunch } from '../../shared/bots/bot-launch'
import { sameBotAgentSetup } from '../../shared/bots/bot-agent-setup'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { botHomeFolder, botsRootFolder, localBotHomeFilesystem } from '../bots/bot-home'
import { hostBotAgentChoices } from '../runtime/rpc/methods/bots-agent-choices'

export const SQUAD_MANAGER_SYSTEM_ROLE = 'squad-manager' as const
export const SQUAD_MANAGER_BOT_NAME = 'Squad 管理员'
const LEGACY_SQUAD_MANAGER_BOT_NAME = 'Orca 管理员'
export const SQUAD_MANAGER_PERMISSION_MODE = 'full-access' as const

export type SquadManagerEngineResolution = {
  agents: BotAgent[]
  defaultAgent: BotAgent | null
  unavailable: Partial<Record<BotAgent, string>>
}

export async function resolveSquadManagerEngines(
  runtime: OrcaRuntimeService
): Promise<SquadManagerEngineResolution> {
  const choices = await hostBotAgentChoices(runtime)
  const ready = new Set<BotAgent>()
  for (const entry of choices.newChatAgents) {
    if (!entry.unavailable) {
      ready.add(entry.agent)
    }
  }
  for (const agent of choices.agents) {
    if (!choices.unavailable[agent]) {
      ready.add(agent)
    }
  }
  const agents = BOT_AGENTS.filter((agent) => ready.has(agent))
  const configuredDefault = choices.defaultAgent
  const defaultAgent =
    configuredDefault && agents.includes(configuredDefault)
      ? configuredDefault
      : (agents[0] ?? null)
  const unavailable: Partial<Record<BotAgent, string>> = {}
  for (const agent of BOT_AGENTS) {
    const reason = choices.unavailable[agent]
    if (reason !== undefined) {
      unavailable[agent] = reason
    }
  }
  return { agents, defaultAgent, unavailable }
}

export function squadManagerUnavailableMessage(
  reason: 'bots_disabled' | 'no_engine' | null,
  botsEnabled: boolean
): string {
  if (!botsEnabled) {
    return 'Bots 功能当前已关闭，请先在设置中启用 Bots 后再使用管理员 AI。'
  }
  if (reason === 'no_engine') {
    return '本机暂未检测到可用的 AI 引擎或尚未登录，请先安装并登录 Claude、Codex 等 Agent；当前可使用关键词降级模式。'
  }
  return ''
}

export function pickSquadManagerEngine(
  engines: SquadManagerEngineResolution,
  requested: BotAgent | undefined,
  existing: Bot | null
): BotAgent | null {
  const preferred = requested ?? existing?.agent ?? engines.defaultAgent
  if (preferred && engines.agents.includes(preferred)) {
    return preferred
  }
  if (requested) {
    return null
  }
  return engines.defaultAgent ?? engines.agents[0] ?? null
}

export async function writeSquadManagerSoul(bot: Bot, prompt: string): Promise<void> {
  try {
    const home = botHomeFolder(bot, botsRootFolder())
    await localBotHomeFilesystem.makeDirectory(home)
    const path = join(home, 'SOUL.md')
    const next = `${prompt.trim()}\n`
    const current = await localBotHomeFilesystem.readText(path)
    if (current === next) {
      return
    }
    await localBotHomeFilesystem.writeText(path, next)
  } catch {
    throw new Error('初始化管理员提示词失败，请检查磁盘权限后重试')
  }
}

export async function ensureSquadManagerBot(
  runtime: OrcaRuntimeService,
  agent: BotAgent,
  existing: Bot | null,
  launch?: BotLaunch | null
): Promise<Bot> {
  if (existing) {
    const nextLaunch =
      launch === undefined
        ? existing.agent === agent
          ? existing.launch
          : undefined
        : (launch ?? undefined)
    const setupSame = sameBotAgentSetup(
      { agent: existing.agent, ...(existing.launch ? { launch: existing.launch } : {}) },
      { agent, ...(nextLaunch ? { launch: nextLaunch } : {}) }
    )
    const permissionsOk =
      existing.permissionMode === SQUAD_MANAGER_PERMISSION_MODE && existing.hostMcpServers === true
    const hasLegacyName = existing.name === LEGACY_SQUAD_MANAGER_BOT_NAME
    if (setupSame && permissionsOk && !hasLegacyName) {
      return existing
    }
    return runtime.bots.update(existing.id, {
      agent,
      permissionMode: SQUAD_MANAGER_PERMISSION_MODE,
      hostMcpServers: true,
      ...(hasLegacyName ? { name: SQUAD_MANAGER_BOT_NAME } : {}),
      ...(launch !== undefined ? { launch } : {})
    })
  }
  const created = await runtime.bots.create(
    {
      name: SQUAD_MANAGER_BOT_NAME,
      agent,
      permissionMode: SQUAD_MANAGER_PERMISSION_MODE,
      ...(launch ? { launch } : {}),
      skipKickoff: true,
      seed: {
        purpose:
          '系统级管理员（完整工具权限）：维护全局角色模板库与生成可编辑建队方案，通过结构化确认卡片交由 owner 确认。'
      }
    },
    { systemRole: SQUAD_MANAGER_SYSTEM_ROLE }
  )
  await runtime.bots.endFirstRun(created.id)
  return runtime.bots.update(created.id, {
    agent: created.agent,
    permissionMode: SQUAD_MANAGER_PERMISSION_MODE,
    hostMcpServers: true
  })
}
