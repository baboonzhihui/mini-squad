import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import type { BotGroup } from '../../shared/bots/bot-group-schema'
import {
  botGroupBoundProjectId,
  currentProjectId,
  projectIdsByRepoId
} from '../../shared/bots/bot-group-project'
import {
  getRepoExecutionHostId,
  getRepoRoutingConnectionId,
  LOCAL_EXECUTION_HOST_ID
} from '../../shared/execution-host/execution-host'
import type { Project } from '../../shared/project/project-types'
import type { Repo } from '../../shared/repository/repo-types'
import { runtimeBotGroups } from './bot-group-runtime'

export type BotGroupProjectScope = { projectId: string; name: string; path: string }

function primaryLocalRepoPath(project: Project, repos: readonly Repo[]): string | null {
  const repoIds = [
    ...(project.members ?? []).map((member) => member.repoId),
    ...(project.sourceRepoIds ?? [])
  ]
  for (const repoId of repoIds) {
    if (!repoId) {
      continue
    }
    const repo = repos.find((entry) => entry.id === repoId)
    if (
      repo &&
      getRepoExecutionHostId(repo) === LOCAL_EXECUTION_HOST_ID &&
      !getRepoRoutingConnectionId(repo)
    ) {
      return repo.path
    }
  }
  return null
}

/** The bound local Project of a group room, with its primary local repo path; null when unbound. */
export function resolveBotGroupProjectScope(
  runtime: OrcaRuntimeService,
  group: Pick<BotGroup, 'projectId' | 'members'>
): BotGroupProjectScope | null {
  const projectId = botGroupBoundProjectId(group, runtime.bots.list())
  if (!projectId) {
    return null
  }
  const projects = runtime.listProjects()
  const current = currentProjectId(projectId, projectIdsByRepoId(projects))
  const project = projects.find((entry) => entry.id === current)
  if (!project) {
    return null
  }
  const path = primaryLocalRepoPath(project, runtime.listRepos())
  return path ? { projectId: project.id, name: project.displayName, path } : null
}

/** A private chat's owner turn hears the project groups its bot belongs to, never another room's text. */
export function botGroupProjectGroupsNote(
  runtime: OrcaRuntimeService,
  botId: string
): string | null {
  const groups = runtimeBotGroups(runtime)
    .store.list()
    .filter((group) => group.members.some((member) => member.botId === botId))
  if (groups.length === 0) {
    return null
  }
  const lines = groups.map((group) => {
    const scope = resolveBotGroupProjectScope(runtime, group)
    return scope
      ? `- ${JSON.stringify(group.name)} → project ${JSON.stringify(scope.name)} at ${JSON.stringify(scope.path)}`
      : `- ${JSON.stringify(group.name)} (no bound project)`
  })
  return `[Squad: you belong to these project groups; use them to say which projects you are part of (each room's chat contents stay isolated):\n${lines.join('\n')}]`
}
