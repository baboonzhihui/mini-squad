// What the manager is told of this computer each turn: projects, bots and what each can do, groups and
// how their work stands.
import { withoutSupersededAgents } from '../../shared/agent-launch/catalog/superseded-agents'
import { join } from 'node:path'
import type { Bot, BotAgent } from '../../shared/bot-types'
import type { BotGroup } from '../../shared/bots/bot-group-schema'
import type { SquadGroupStatus } from '../../shared/bots/squad-group-status'
import { BOT_OWN_SKILLS_FOLDER } from '../../shared/bots/bot-package'
import { botHomeFolder, localBotHomeFilesystem } from '../bots/bot-home'
import { botMentionNames } from '../../shared/bots/bot-mention-names'
import { isBotAgentEnabled } from '../bots/bot-group-agent-enabled'
import { runtimeBotGroups } from '../bots/bot-group-runtime'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { readSquadGroupsStatus } from './squad-groups-status'
import { readSquadManagerProfile } from './squad-manager-session'
import { isAboutCleanup, readSquadManagerCleanup } from './squad-manager-cleanup'
import { engineModelsReader } from './squad-manager-card-models'
import type { EngineModel, SquadManagerPromptContext } from './squad-manager-prompt'

/** Each is a page or so of text. */
const SOULS_MAX = 20

export type SquadManagerEngineChoices = {
  agents: BotAgent[]
  defaultAgent: BotAgent | null
}

async function readProjectBranch(
  runtime: OrcaRuntimeService,
  repoId: string
): Promise<string | null> {
  try {
    const listed = await runtime.listManagedWorktrees(repoId, 20, false)
    const main =
      listed.worktrees.find((worktree) => worktree.isMainWorktree && worktree.branch) ??
      listed.worktrees.find((worktree) => worktree.branch)
    return main?.branch?.replace(/^refs\/heads\//, '') ?? null
  } catch {
    return null
  }
}

async function readProjects(
  runtime: OrcaRuntimeService
): Promise<SquadManagerPromptContext['projects']> {
  const repoIds = new Set(runtime.listRepos().map((repo) => repo.id))
  return Promise.all(
    runtime.listProjects().map(async (project) => {
      const repoId = project.sourceRepoIds.find((id) => repoIds.has(id))
      return {
        id: project.id,
        name: project.displayName,
        branch: repoId ? await readProjectBranch(runtime, repoId) : null
      }
    })
  )
}

/** The bots the talk names, whose SOUL.md the manager may be asked to edit; all when it says so. */
function talkedAbout(bots: readonly Bot[], talk: string): Set<string> {
  const text = talk.toLowerCase()
  const everyone = /(所有|全部|每个|all|every)[^\n，。,.]{0,4}(bot|机器人|成员|角色)/.test(text)
  return new Set(
    bots
      .filter(
        (bot) => everyone || botMentionNames(bot).some((name) => text.includes(name.toLowerCase()))
      )
      .slice(0, SOULS_MAX)
      .map((bot) => bot.id)
  )
}

async function readBots(
  runtime: OrcaRuntimeService,
  talk: string
): Promise<SquadManagerPromptContext['bots']> {
  const roster = await runtime.bots.roster().catch(() => [])
  const named = talkedAbout(runtime.bots.list(), talk)
  return Promise.all(
    runtime.bots.list().map(async (bot) => ({
      id: bot.id,
      name: bot.name,
      role: roster.find((entry) => entry.id === bot.id)?.specialty ?? null,
      agent: bot.agent,
      agentDisabled: !isBotAgentEnabled(runtime, bot.agent),
      model: bot.launch?.model ?? null,
      paused: bot.paused,
      projectId: bot.projectId ?? null,
      skills: await localBotHomeFilesystem.listNames(
        join(botHomeFolder(bot), BOT_OWN_SKILLS_FOLDER)
      ),
      soul: named.has(bot.id)
        ? await localBotHomeFilesystem.readText(join(botHomeFolder(bot), 'SOUL.md'))
        : null
    }))
  )
}

const ABOUT_MODELS = /模型|引擎|难度|\bmodels?\b|\bengines?\b/i
const MODELS_MAX = 12

/** Engines list their newest first. A long list that describes nothing, such as OpenCode's 160, gives
 *  the manager nothing to choose by. */
async function readModels(
  runtime: OrcaRuntimeService,
  agents: readonly BotAgent[]
): Promise<Map<BotAgent, readonly EngineModel[]>> {
  const read = engineModelsReader(runtime)
  const lists = await Promise.all(agents.map(async (agent) => [agent, await read(agent)] as const))
  return new Map(
    lists.flatMap(([agent, models]) =>
      models &&
      (models.length <= MODELS_MAX * 2 || models.some((model) => Boolean(model.description)))
        ? [[agent, models.slice(0, MODELS_MAX)] as const]
        : []
    )
  )
}

function listGroups(runtime: OrcaRuntimeService): BotGroup[] {
  try {
    return runtimeBotGroups(runtime).store.list()
  } catch (error) {
    console.warn('[squad-manager] could not list the groups:', error)
    return []
  }
}

export async function collectSquadManagerPromptContext(
  runtime: OrcaRuntimeService,
  engines: SquadManagerEngineChoices,
  /** The owner's message and the exchange before it. */
  talk: string
): Promise<SquadManagerPromptContext> {
  const enabledAgents = engines.agents.filter((agent) => isBotAgentEnabled(runtime, agent))
  const preferredDefault =
    engines.defaultAgent && enabledAgents.includes(engines.defaultAgent)
      ? engines.defaultAgent
      : null
  const agents = withoutSupersededAgents(
    enabledAgents,
    (agent) => agent,
    () => true,
    preferredDefault
  )
  const defaultEngine =
    preferredDefault && agents.includes(preferredDefault) ? preferredDefault : (agents[0] ?? null)
  const groups = listGroups(runtime)
  const [projects, bots, models, statuses, cleanup] = await Promise.all([
    readProjects(runtime),
    readBots(runtime, talk),
    ABOUT_MODELS.test(talk) ? readModels(runtime, agents) : undefined,
    readSquadGroupsStatus(runtime).catch((error: unknown): SquadGroupStatus[] | null => {
      console.warn('[squad-manager] could not read how the groups stand:', error)
      return null
    }),
    isAboutCleanup(talk)
      ? readSquadManagerCleanup(runtime, groups).catch((error: unknown) => {
          console.warn('[squad-manager] could not read what was cleaned up:', error)
          return null
        })
      : undefined
  ])
  return {
    managerName: readSquadManagerProfile(runtime).name,
    projects,
    bots,
    groups: groups.map((group) => ({
      id: group.id,
      name: group.name,
      projectId: group.projectId ?? null,
      archivedAt: group.archivedAt ?? null,
      botIds: group.members.map((member) => member.botId),
      status: statuses?.find((status) => status.groupId === group.id) ?? null
    })),
    engines: agents,
    ...(models ? { models } : {}),
    ...(cleanup === undefined ? {} : { cleanup }),
    defaultEngine
  }
}
