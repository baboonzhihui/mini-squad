import type { BotAgent } from '../../../../shared/bot-types'
import { BOT_GROUP_NAME_MAX_LENGTH } from '../../../../shared/bots/bot-group-pick'
import { botTemplate, SQUAD_ROLE_PRESETS } from '../../../../shared/bots/bot-templates'

export type ManagerMessage = {
  id: string
  sender: 'hr' | 'user'
  time: string
  text: string
}

export type RoleDraft = {
  templateId: string
  handle: string
  name: string
  roleTitle: string
  agent: BotAgent
  summary: string
  selected: boolean
}

export type SquadProposal = {
  groupName: string
  projectId: string
  members: RoleDraft[]
}

const ROLE_KEYWORDS: Record<string, readonly string[]> = {
  'squad-pm': ['pm', '产品', '项目经理', '统筹', '拆解'],
  'squad-frontend': ['前端', 'frontend', 'ui', '页面', 'react', 'web'],
  'squad-backend': ['后端', 'backend', 'api', '接口', '服务', '数据库'],
  'squad-qa': ['测试', 'tester', 'qa', '回归', 'e2e', '验收'],
  'squad-security': ['安全', '审计', 'security', 'audit', '权限', '鉴权', '评审']
}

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
  }
] as const

export function formatSquadManagerHm(date: Date = new Date()): string {
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}

export function makeUniqueSquadBotName(base: string, takenLower: Set<string>): string {
  const trimmed = base.trim()
  if (!takenLower.has(trimmed.toLowerCase())) {
    takenLower.add(trimmed.toLowerCase())
    return trimmed
  }
  for (let index = 2; index <= 99; index += 1) {
    const candidate = `${trimmed}-${index}`
    if (!takenLower.has(candidate.toLowerCase())) {
      takenLower.add(candidate.toLowerCase())
      return candidate
    }
  }
  return `${trimmed}-${Date.now().toString(36)}`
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

export function buildSquadProposalFromPrompt(
  prompt: string,
  defaultProjectId: string
): SquadProposal {
  const lower = prompt.toLowerCase()
  const matchedIds = new Set<string>()
  for (const [templateId, keywords] of Object.entries(ROLE_KEYWORDS)) {
    if (keywords.some((kw) => lower.includes(kw))) {
      matchedIds.add(templateId)
    }
  }
  const selectAll = matchedIds.size === 0
  return {
    groupName: deriveGroupNameFromPrompt(prompt),
    projectId: defaultProjectId,
    members: SQUAD_ROLE_PRESETS.map((preset) => {
      const tpl = botTemplate(preset.templateId)
      return {
        templateId: preset.templateId,
        handle: preset.handle,
        name: preset.defaultName,
        roleTitle: tpl?.name ?? preset.defaultName,
        agent: preset.defaultAgent,
        summary: preset.summary,
        selected: selectAll || matchedIds.has(preset.templateId)
      }
    })
  }
}
