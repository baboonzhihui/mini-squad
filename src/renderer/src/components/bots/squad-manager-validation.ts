import type { Bot } from '../../../../shared/bot-types'
import { BOT_NAME_MAX_LENGTH } from '../../../../shared/bot-types'
import { BOT_GROUP_NAME_MAX_LENGTH } from '../../../../shared/bots/bot-group-pick'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'
import { SQUAD_PROPOSAL_MIN_MEMBERS, type SquadProposal } from './squad-manager-contract'
import {
  squadHandleError,
  squadSkillsError,
  SQUAD_DOES_MAX_LENGTH,
  SQUAD_PURPOSE_MAX_LENGTH,
  SQUAD_REPORTS_MAX_LENGTH,
  SQUAD_WATCHES_MAX_LENGTH
} from './squad-manager-role-helpers'
import { SQUAD_MAX_MEMBERS } from './squad-manager-proposal-edit'
import { squadBotMatchesReuseRule } from './squad-manager-reuse'

const CONTROL_CHARS = /\p{Cc}/u

export type ProposalMemberErrors = {
  name?: string
  handle?: string
  purpose?: string
  skills?: string
  staffing?: string
  duplicateName?: string
  duplicateHandle?: string
}

export type SquadProposalValidation = {
  valid: boolean
  errors: string[]
  summary: string | null
  selectedCount: number
  memberErrors: Record<string, ProposalMemberErrors>
}

export function validateSquadProposal(
  proposal: SquadProposal,
  options: {
    existingBots: readonly Bot[]
    projectIds: ReadonlySet<string>
  }
): SquadProposalValidation {
  const errors: string[] = []
  const memberErrors: Record<string, ProposalMemberErrors> = {}
  const selected = proposal.members.filter((member) => member.selected)
  const localBotsById = new Map(
    options.existingBots
      .filter((bot) => bot.hostId === LOCAL_EXECUTION_HOST_ID)
      .map((bot) => [bot.id, bot] as const)
  )

  const patchMemberError = (key: string, patch: ProposalMemberErrors): void => {
    memberErrors[key] = { ...memberErrors[key], ...patch }
  }

  const groupName = proposal.groupName.trim()
  if (!groupName) {
    errors.push('请输入群组名称')
  } else if (groupName.length > BOT_GROUP_NAME_MAX_LENGTH) {
    errors.push(`群组名称不能超过 ${BOT_GROUP_NAME_MAX_LENGTH} 个字符`)
  } else if (CONTROL_CHARS.test(groupName)) {
    errors.push('群组名称不能包含控制字符')
  }

  if (!proposal.projectId) {
    errors.push('请选择真实存在的绑定项目')
  } else if (!options.projectIds.has(proposal.projectId)) {
    errors.push('绑定的项目不存在，请重新选择项目')
  }

  if (selected.length < SQUAD_PROPOSAL_MIN_MEMBERS) {
    errors.push(`至少需要 ${SQUAD_PROPOSAL_MIN_MEMBERS} 名选中成员才能提交`)
  }
  if (proposal.members.length > SQUAD_MAX_MEMBERS) {
    errors.push(`成员总数不能超过 ${SQUAD_MAX_MEMBERS} 名`)
  }

  const reuseCounts = new Map<string, string[]>()

  for (const member of proposal.members) {
    const name = member.name.trim()
    const handle = member.handle.trim()
    const purpose = member.purpose.trim()

    if (!name) {
      patchMemberError(member.key, { name: '请输入成员名称' })
    } else if (name.length > BOT_NAME_MAX_LENGTH) {
      patchMemberError(member.key, { name: `名称不能超过 ${BOT_NAME_MAX_LENGTH} 个字符` })
    } else if (CONTROL_CHARS.test(name)) {
      patchMemberError(member.key, { name: '名称不能包含控制字符' })
    }

    const handleError = squadHandleError(handle)
    if (handleError) {
      patchMemberError(member.key, { handle: handleError })
    }

    if (!purpose) {
      patchMemberError(member.key, { purpose: '请输入角色定位 purpose' })
    } else if (purpose.length > SQUAD_PURPOSE_MAX_LENGTH) {
      patchMemberError(member.key, {
        purpose: `角色定位不能超过 ${SQUAD_PURPOSE_MAX_LENGTH} 个字符`
      })
    } else if (CONTROL_CHARS.test(purpose)) {
      patchMemberError(member.key, { purpose: '角色定位不能包含控制字符或换行' })
    }

    const skillsError = squadSkillsError(member.skills)
    if (skillsError) {
      patchMemberError(member.key, { skills: skillsError })
    }

    for (const [field, value, max] of [
      ['watches', member.watches ?? '', SQUAD_WATCHES_MAX_LENGTH],
      ['does', member.does ?? '', SQUAD_DOES_MAX_LENGTH],
      ['reports', member.reports ?? '', SQUAD_REPORTS_MAX_LENGTH]
    ] as const) {
      if (value.length > max) {
        errors.push(`成员 ${field} 不能超过 ${max} 个字符`)
      } else if (value && CONTROL_CHARS.test(value)) {
        errors.push(`成员 ${field} 不能包含控制字符或换行`)
      }
    }

    if (!member.selected) {
      continue
    }

    if (member.staffing.mode === 'reuse') {
      const target = member.staffing.botId ? localBotsById.get(member.staffing.botId) : undefined
      if (!target) {
        patchMemberError(member.key, {
          staffing: '复用的 Bot 不存在，请重新选择或切换为新建'
        })
      } else if (!squadBotMatchesReuseRule(member, target)) {
        patchMemberError(member.key, {
          staffing: '复用的 Bot 与角色模板或成员名称不匹配，请重新选择或切换为新建'
        })
      } else {
        const ids = reuseCounts.get(member.staffing.botId) ?? []
        reuseCounts.set(member.staffing.botId, [...ids, member.key])
      }
    }
  }

  // Shared schema forbids duplicate names and handles across ALL members, selected or not.
  const allNameCounts = new Map<string, string[]>()
  const allHandleCounts = new Map<string, string[]>()
  for (const member of proposal.members) {
    const name = member.name.trim().toLowerCase()
    if (name) {
      allNameCounts.set(name, [...(allNameCounts.get(name) ?? []), member.key])
    }
    const handle = member.handle.trim().toLowerCase()
    if (handle) {
      allHandleCounts.set(handle, [...(allHandleCounts.get(handle) ?? []), member.key])
    }
  }
  for (const [name, keys] of allNameCounts) {
    if (keys.length > 1) {
      for (const key of keys) {
        patchMemberError(key, { duplicateName: `成员名称「${name}」重复` })
      }
      errors.push(`成员名称「${name}」重复`)
    }
  }
  for (const [handle, keys] of allHandleCounts) {
    if (keys.length > 1) {
      for (const key of keys) {
        patchMemberError(key, { duplicateHandle: `@${handle} 重复` })
      }
      errors.push(`handle「@${handle}」重复`)
    }
  }
  for (const keys of reuseCounts.values()) {
    if (keys.length > 1) {
      for (const key of keys) {
        patchMemberError(key, { staffing: '同一个已有 Bot 不能被多名成员重复复用' })
      }
      errors.push('同一个已有 Bot 不能被多名成员重复复用')
    }
  }

  for (const entry of Object.values(memberErrors)) {
    for (const message of Object.values(entry)) {
      if (message) {
        errors.push(message)
      }
    }
  }

  const uniqueErrors = [...new Set(errors)]
  return {
    valid: uniqueErrors.length === 0,
    errors: uniqueErrors,
    summary: uniqueErrors[0] ?? null,
    selectedCount: selected.length,
    memberErrors
  }
}
