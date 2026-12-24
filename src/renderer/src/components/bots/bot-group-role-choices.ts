import type { Bot } from '../../../../shared/bot-types'
import { mascotAvatar } from '../../../../shared/bot-avatar'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'
import type { Project } from '../../../../shared/project/project-types'
import { isBuiltinSquadRoleId, type SquadRoleProfile } from './squad-manager-contract'

type ProjectRef = Pick<Project, 'id' | 'sourceRepoIds'>

/** The listed project a bot is bound to; null once that project was removed or added again. */
function boundProjectId(bot: Bot, projects: readonly ProjectRef[]): string | null {
  const repoId = bot.projectId?.replace(/^repo:/, '')
  if (!repoId) {
    return null
  }
  return (
    projects.find(
      (project) => project.id === bot.projectId || project.sourceRepoIds.includes(repoId)
    )?.id ?? null
  )
}

function playsRole(bot: Bot, role: SquadRoleProfile): boolean {
  return role.source === 'builtin'
    ? bot.templateId === role.id
    : !isBuiltinSquadRoleId(bot.templateId ?? '') && bot.name === role.name
}

function freeName(name: string, taken: ReadonlySet<string>): string {
  let free = name
  for (let n = 2; taken.has(free.toLowerCase()); n += 1) {
    free = `${name} ${n}`
  }
  return free
}

/** Each role with the bot it would reuse, or the free name its new bot would take. */
export function groupRoleChoices(
  roles: readonly SquadRoleProfile[],
  bots: readonly Bot[],
  projects: readonly ProjectRef[],
  projectId: string
) {
  const here = bots.filter((bot) => bot.hostId === LOCAL_EXECUTION_HOST_ID)
  const usable = projectId ? here.filter((bot) => !bot.systemRole && !bot.paused) : []
  const taken = new Set(here.map((bot) => bot.name.toLowerCase()))
  return roles.map((role) => {
    // A bot bound to another project carries that project's secrets, so it is never offered.
    const fits = (bound: string | null) =>
      usable.filter((bot) => playsRole(bot, role) && boundProjectId(bot, projects) === bound)
    const inProject = fits(projectId)
    const matches = inProject.length > 0 ? inProject : fits(null)
    const existing = matches.find((bot) => bot.name === role.name) ?? matches.at(0)
    const newName = freeName(role.name, taken)
    taken.add(newName.toLowerCase())
    const face = {
      id: `role:${role.id}`,
      hostId: LOCAL_EXECUTION_HOST_ID,
      name: newName,
      avatar: role.mascot ? mascotAvatar(role.mascot) : null
    } as const
    return { role, existing, newName, face }
  })
}

export type GroupRoleChoice = ReturnType<typeof groupRoleChoices>[number]
