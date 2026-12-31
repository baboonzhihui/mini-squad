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
import type { BotGroupCode, BotGroupCopy } from '../../shared/bots/bot-group-code'
import type { Project } from '../../shared/project/project-types'
import { isFolderRepo } from '../../shared/repository/repo-kind'
import type { Repo } from '../../shared/repository/repo-types'
import { runtimeBotGroups } from './bot-group-runtime'

/** How a room may change its project: in its own copy, in one it has yet to make, or in place. */
export type BotGroupProjectWay =
  | { kind: 'copy'; copy: BotGroupCopy }
  | { kind: 'no-copy-yet' }
  | { kind: 'in-place' }

export type BotGroupProjectScope = {
  projectId: string
  name: string
  /** The folder the room works in now. */
  path: string
  /** The project's own folder, which its other groups share. */
  projectPath: string
  way: BotGroupProjectWay
}

function primaryLocalRepo(project: Project, repos: readonly Repo[]): Repo | null {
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
      return repo
    }
  }
  return null
}

type ScopedGroup = Pick<BotGroup, 'id' | 'projectId' | 'members'>

/** The bound local Project of a group and its primary local repo; null when unbound, or when the
 *  project is on a host this computer only reaches over SSH. */
export function resolveBotGroupRepo(
  runtime: Pick<OrcaRuntimeService, 'bots' | 'listProjects' | 'listRepos'>,
  group: Pick<BotGroup, 'projectId' | 'members'>
): { project: Project; repo: Repo } | null {
  const projectId = botGroupBoundProjectId(group, runtime.bots.list())
  if (!projectId) {
    return null
  }
  const projects = runtime.listProjects()
  const current = currentProjectId(projectId, projectIdsByRepoId(projects))
  const project = projects.find((entry) => entry.id === current)
  const repo = project && primaryLocalRepo(project, runtime.listRepos())
  return project && repo ? { project, repo } : null
}

/** Where a group's room works in its bound local Project; null when it has none. */
export function resolveBotGroupProjectScope(
  runtime: OrcaRuntimeService,
  group: ScopedGroup
): BotGroupProjectScope | null {
  const found = resolveBotGroupRepo(runtime, group)
  if (!found) {
    return null
  }
  const { project, repo } = found
  const way = botGroupProjectWay(repo, runtimeBotGroups(runtime).code.shown(group.id))
  return {
    projectId: project.id,
    name: project.displayName,
    path: way.kind === 'copy' ? way.copy.path : repo.path,
    projectPath: repo.path,
    way
  }
}

export function botGroupProjectWay(
  repo: Pick<Repo, 'id' | 'kind'>,
  code: BotGroupCode
): BotGroupProjectWay {
  if (isFolderRepo(repo) || code.directEdit || code.finishing) {
    return { kind: 'in-place' }
  }
  return code.copy?.repoId === repo.id ? { kind: 'copy', copy: code.copy } : { kind: 'no-copy-yet' }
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
