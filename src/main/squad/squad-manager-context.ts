// Gathers real host state for the manager prompt: projects/branches, bots, role library and groups.
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { runtimeBotGroups } from '../bots/bot-group-runtime'
import { defaultSquadRoleLibrary, type SquadRoleLibrary } from './squad-role-library'
import type { SquadManagerPromptContext } from './squad-manager-prompt'
import type { BotAgent } from '../../shared/bot-types'
import type { SquadRoleProfile } from '../../shared/bots/squad-role-profile'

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
    if (!main?.branch) {
      return null
    }
    return main.branch.replace(/^refs\/heads\//, '')
  } catch {
    return null
  }
}

export async function collectSquadManagerPromptContext(
  runtime: OrcaRuntimeService,
  engines: SquadManagerEngineChoices,
  roleLibrary: SquadRoleLibrary = defaultSquadRoleLibrary()
): Promise<SquadManagerPromptContext> {
  const repos = runtime.listRepos()
  const projects = runtime.listProjects()
  const repoById = new Map(repos.map((repo) => [repo.id, repo]))
  const projectRepo = (sourceRepoIds: readonly string[]) =>
    sourceRepoIds.map((id) => repoById.get(id)).find((repo) => repo !== undefined) ?? null
  const [branches, roles, roster] = await Promise.all([
    Promise.all(
      projects.map((project) => {
        const repo = projectRepo(project.sourceRepoIds)
        return repo ? readProjectBranch(runtime, repo.id) : Promise.resolve(null)
      })
    ),
    roleLibrary.list().catch(() => [] as SquadRoleProfile[]),
    runtime.bots.roster().catch(() => [])
  ])
  const records = runtime.bots.list()
  const bots = roster.slice(0, 60).map((entry) => {
    const record = records.find((bot) => bot.id === entry.id)
    return {
      id: entry.id,
      name: entry.name,
      role: entry.specialty,
      projectId: record?.projectId ?? null,
      agent: entry.agent
    }
  })
  let groups: SquadManagerPromptContext['groups'] = []
  if (runtime.bots.enabled()) {
    try {
      groups = runtimeBotGroups(runtime)
        .store.list()
        .map((group) => ({
          id: group.id,
          name: group.name,
          projectId: group.projectId ?? null,
          botIds: group.members.map((member) => member.botId),
          replyBotId: group.replyMode.kind === 'bot' ? group.replyMode.botId : null
        }))
    } catch {
      groups = []
    }
  }
  return {
    projects: projects.map((project, index) => {
      const repo = projectRepo(project.sourceRepoIds)
      return {
        id: project.id,
        name: project.displayName,
        path: repo?.path ?? '（多仓库/无本地主路径）',
        branch: branches[index] ?? null
      }
    }),
    bots,
    roles,
    groups,
    engines: engines.agents,
    defaultEngine: engines.defaultAgent
  }
}
