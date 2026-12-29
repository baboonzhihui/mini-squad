// The jobs a project group needs: one bot that plans, one that builds, one that checks.
import type { Bot } from '../bot-types'

export const SQUAD_GROUP_ROLES = ['lead', 'developer', 'tester'] as const
export type SquadGroupRole = (typeof SQUAD_GROUP_ROLES)[number]

type RoleNamed = Pick<Bot, 'name'> & Partial<Pick<Bot, 'handle' | 'templateId'>>

const ROLE_OF_TEMPLATE: Readonly<Record<string, SquadGroupRole>> = {
  'squad-tech-lead': 'lead',
  'squad-frontend': 'developer',
  'squad-backend': 'developer',
  'squad-qa': 'tester'
}

// In this order: 「测试工程师」 tests, though 「工程师」 alone builds.
const ROLE_NAMES: readonly [SquadGroupRole, RegExp][] = [
  [
    'lead',
    /技术经理|技术负责人|技术主管|架构|\btech(?:nical)?[ -]?(?:lead|manager)\b|\barchitect\b/i
  ],
  ['tester', /测试|測試|验收|驗收|\bqa\b|\btest(?:er|ing)?\b/i],
  [
    'developer',
    /前端|后端|後端|全栈|全端|开发|開發|工程师|工程師|\bfront[ -]?end\b|\bback[ -]?end\b|\bfull[ -]?stack\b|\bdev(?:eloper)?\b|\bengineer\b/i
  ]
]

export function squadGroupRoleOf(bot: RoleNamed): SquadGroupRole | null {
  const words = `${bot.name} ${bot.handle ?? ''}`
  return (
    ROLE_NAMES.find(([, pattern]) => pattern.test(words))?.[0] ??
    ROLE_OF_TEMPLATE[bot.templateId ?? ''] ??
    null
  )
}

export function missingSquadGroupRoles(bots: readonly RoleNamed[]): SquadGroupRole[] {
  const held = new Set(bots.map(squadGroupRoleOf))
  return SQUAD_GROUP_ROLES.filter((role) => !held.has(role))
}

/** Who answers a post that names nobody: the bot that plans, else the first. */
export function squadGroupReplier<T extends RoleNamed>(bots: readonly T[]): T | undefined {
  return bots.find((bot) => squadGroupRoleOf(bot) === 'lead') ?? bots[0]
}
