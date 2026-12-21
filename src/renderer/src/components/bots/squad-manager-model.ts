import type { Bot } from '../../../../shared/bot-types'
import { BOT_GROUP_NAME_MAX_LENGTH } from '../../../../shared/bots/bot-group-pick'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'
import {
  squadRoleProfilesFromBuiltins,
  type SquadProposal,
  type SquadProposalMember
} from './squad-manager-contract'

export * from './squad-manager-role-helpers'
export * from './squad-manager-proposal-edit'
export * from './squad-manager-reuse'
export * from './squad-manager-validation'

export const SQUAD_QUICK_EXAMPLES = [
  {
    label: '示例：重构订单对账服务（3 人小队）',
    prompt: '我要重构订单对账服务，需要 PM、后端和测试各 1 名'
  },
  {
    label: '示例：移动端性能优化（4 人小队）',
    prompt: '新建一个移动端首页性能优化项目，配齐 PM、前端、后端、测试'
  },
  {
    label: '示例：全员标准特战队（5 人）',
    prompt: '组建一支标准 5 人特战队，配齐 PM、前端、后端、测试、安全审计'
  },
  {
    label: '示例：新建项目经理角色模板',
    prompt: '帮我新建一个项目经理的角色模板，补充清晰职责并保存到全局角色库'
  }
] as const

export function formatSquadManagerHm(date: Date = new Date()): string {
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}

/** Transient proposal id for locally built proposals (fallback or manual drafts). */
export function newSquadProposalId(): string {
  return `proposal-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
}

function deriveGroupNameFromPrompt(prompt: string): string {
  const cleaned = prompt
    .replace(/^(我要|新建一个|组建一个|组建|帮我|请)?/, '')
    .split(/[，,。.!！\n]/)[0]
    ?.replace(/(项目|需要.+|配齐.+)$/, '')
    .trim()
  if (cleaned && cleaned.length >= 2) {
    return cleaned.slice(0, BOT_GROUP_NAME_MAX_LENGTH)
  }
  return '新特战队项目群'
}

export function findReusableLocalBot(
  existingBots: readonly Bot[],
  role: { templateId?: string; roleId?: string; name?: string; handle?: string }
): Bot | null {
  const local = existingBots.filter((bot) => bot.hostId === LOCAL_EXECUTION_HOST_ID)
  const templateIds = [role.roleId, role.templateId].filter(
    (id): id is string => typeof id === 'string' && id.length > 0
  )
  if (templateIds.length > 0) {
    const byTemplate = local.find(
      (bot) => bot.templateId !== undefined && templateIds.includes(bot.templateId)
    )
    if (byTemplate) {
      return byTemplate
    }
  }
  const names = new Set(
    [role.name, role.handle]
      .map((name) => name?.trim().toLowerCase())
      .filter((name): name is string => Boolean(name))
  )
  return local.find((bot) => names.has(bot.name.trim().toLowerCase())) ?? null
}

/**
 * Local keyword fallback, used ONLY when the backend reports no usable AI engine / signed-out
 * session. The returned proposal is still fully editable and only applied after explicit confirm.
 */
export function buildFallbackSquadProposal({
  prompt,
  defaultProjectId,
  existingBots = []
}: {
  prompt: string
  defaultProjectId: string
  existingBots?: readonly Bot[]
}): SquadProposal {
  const lower = prompt.toLowerCase()
  const keywordMap: Record<string, readonly string[]> = {
    'squad-pm': ['pm', '产品', '项目经理', '统筹', '拆解'],
    'squad-frontend': ['前端', 'frontend', 'ui', '页面', 'react', 'web'],
    'squad-backend': ['后端', 'backend', 'api', '接口', '服务', '数据库'],
    'squad-qa': ['测试', 'tester', 'qa', '回归', 'e2e', '验收'],
    'squad-security': ['安全', '审计', 'security', 'audit', '权限', '鉴权', '评审']
  }
  const matchedIds = new Set<string>()
  for (const [roleId, keywords] of Object.entries(keywordMap)) {
    if (keywords.some((keyword) => lower.includes(keyword))) {
      matchedIds.add(roleId)
    }
  }
  const selectAll = matchedIds.size === 0
  const members: SquadProposalMember[] = squadRoleProfilesFromBuiltins().map((profile, index) => {
    const reusable = findReusableLocalBot(existingBots, {
      roleId: profile.id,
      name: profile.name,
      handle: profile.handle
    })
    return {
      key: `fallback-${index + 1}-${profile.id}`,
      roleId: profile.id,
      name: profile.name,
      handle: profile.handle,
      purpose: profile.purpose,
      ...(profile.watches ? { watches: profile.watches } : {}),
      ...(profile.does ? { does: profile.does } : {}),
      ...(profile.reports ? { reports: profile.reports } : {}),
      skills: [...profile.skills],
      agent: profile.defaultAgent,
      ...(profile.mascot ? { mascot: profile.mascot } : {}),
      selected: selectAll || matchedIds.has(profile.id),
      staffing: reusable ? { mode: 'reuse', botId: reusable.id } : { mode: 'new' }
    }
  })
  return {
    version: 1,
    proposalId: newSquadProposalId(),
    groupName: deriveGroupNameFromPrompt(prompt),
    projectId: defaultProjectId,
    members,
    managerSummary: '关键词降级模式生成的示例方案（未调用 AI 引擎）'
  }
}
