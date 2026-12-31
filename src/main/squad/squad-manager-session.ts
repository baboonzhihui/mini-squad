// Engine detection and hidden system bot lifecycle for the Squad manager session.
import { join } from 'node:path'
import type { Bot, BotAgent } from '../../shared/bot-types'
import { BOT_AGENTS } from '../../shared/bot-types'
import type { BotLaunch } from '../../shared/bots/bot-launch'
import { SQUAD_MANAGER_TITLE, type SquadManagerProfile } from '../../shared/bots/squad-manager'
import { sameBotAgentSetup } from '../../shared/bots/bot-agent-setup'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { botHomeFolder, botsRootFolder, localBotHomeFilesystem } from '../bots/bot-home'
import { isBotAgentEnabled } from '../bots/bot-group-agent-enabled'
import { hostBotAgentChoices } from '../runtime/rpc/methods/bots-agent-choices'

export const SQUAD_MANAGER_SYSTEM_ROLE = 'squad-manager' as const
/** Names earlier releases gave it, never its owner's choice. */
const EARLIER_NAMES: readonly string[] = ['Orca 管理员', 'Squad 管理员']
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
  const agents = BOT_AGENTS.filter((agent) => ready.has(agent) && isBotAgentEnabled(runtime, agent))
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
    return 'Bots 功能当前已关闭，请先在设置中启用 Bots。'
  }
  if (reason === 'no_engine') {
    return '本机暂未检测到可用的 AI 引擎或尚未登录，请先安装并登录 Claude、Codex 等 Agent。'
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
    throw new Error('准备对话失败，请检查磁盘权限后重试')
  }
}

/** Its title, numbered past a bot of the owner's that already goes by it. */
function freeTitle(runtime: OrcaRuntimeService): string {
  const taken = new Set(runtime.bots.list().map((bot) => bot.name.toLowerCase()))
  let name: string = SQUAD_MANAGER_TITLE
  for (let n = 2; taken.has(name.toLowerCase()); n += 1) {
    name = `${SQUAD_MANAGER_TITLE} ${n}`
  }
  return name
}

export function readSquadManagerProfile(
  runtime: Pick<OrcaRuntimeService, 'bots'>
): SquadManagerProfile {
  const bot = runtime.bots.systemBot(SQUAD_MANAGER_SYSTEM_ROLE)
  return {
    name: !bot || EARLIER_NAMES.includes(bot.name) ? SQUAD_MANAGER_TITLE : bot.name,
    // A new bot gets a random picture; only a picked one has a revision.
    avatar: bot?.avatarRevision ? bot.avatar : null
  }
}

/** Its owner may name it before its first message, so it is made here when it isn't yet. */
export async function updateSquadManagerProfile(
  runtime: OrcaRuntimeService,
  changes: { name?: string; avatar?: string | null }
): Promise<SquadManagerProfile> {
  runtime.bots.assertEnabled()
  const existing = runtime.bots.systemBot(SQUAD_MANAGER_SYSTEM_ROLE)
  let bot = existing
  if (!bot) {
    const engine = pickSquadManagerEngine(
      await resolveSquadManagerEngines(runtime),
      undefined,
      null
    )
    if (!engine) {
      throw new Error(squadManagerUnavailableMessage('no_engine', true))
    }
    bot = await ensureSquadManagerBot(runtime, engine, null)
  }
  await runtime.bots.update(bot.id, changes)
  return readSquadManagerProfile(runtime)
}

const creating = new WeakMap<OrcaRuntimeService, Promise<Bot>>()

/** The manager as it is, made on `agent` if this is its first use. Two first uses at once, such as a
 *  message and a stopped group, still make one. */
export function requireSquadManagerBot(
  runtime: OrcaRuntimeService,
  agent: BotAgent,
  launch?: BotLaunch | null
): Promise<Bot> {
  const existing = runtime.bots.systemBot(SQUAD_MANAGER_SYSTEM_ROLE)
  const underWay = creating.get(runtime)
  if (underWay || existing) {
    return underWay ?? Promise.resolve(existing!)
  }
  const made = makeSquadManagerBot(runtime, agent, launch).finally(() => creating.delete(runtime))
  creating.set(runtime, made)
  return made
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
    const hasEarlierName = EARLIER_NAMES.includes(existing.name)
    if (setupSame && permissionsOk && !hasEarlierName) {
      return existing
    }
    return runtime.bots.update(existing.id, {
      agent,
      permissionMode: SQUAD_MANAGER_PERMISSION_MODE,
      hostMcpServers: true,
      ...(hasEarlierName ? { name: freeTitle(runtime) } : {}),
      ...(launch !== undefined ? { launch } : {})
    })
  }
  return requireSquadManagerBot(runtime, agent, launch).then((bot) =>
    bot.agent === agent ? bot : ensureSquadManagerBot(runtime, agent, bot, launch)
  )
}

async function makeSquadManagerBot(
  runtime: OrcaRuntimeService,
  agent: BotAgent,
  launch: BotLaunch | null | undefined
): Promise<Bot> {
  const created = await runtime.bots.create(
    {
      name: freeTitle(runtime),
      agent,
      permissionMode: SQUAD_MANAGER_PERMISSION_MODE,
      ...(launch ? { launch } : {}),
      skipKickoff: true,
      seed: {
        purpose: 'Squad 的管家：维护 Bot、按需求建群、说明各群组进展，改动都经 owner 确认。'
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
