// @vitest-environment happy-dom

import { afterEach, describe, expect, it } from 'vitest'
import type { Bot } from '../../../../shared/bot-types'
import { formatSquadProposalBlock } from '../../../../shared/bots/squad-proposal'
import {
  parseSquadProposal,
  SquadProposalSchema,
  squadRoleProfilesFromBuiltins,
  type SquadProposal,
  type SquadRoleProfile
} from './squad-manager-contract'
import {
  addInlineCustomMember,
  addMemberFromRole,
  buildFallbackSquadProposal,
  isValidCustomSquadRoleId,
  memberRoleProfileMatches,
  memberToCustomRoleProfile,
  normalizeIncomingProposal,
  prepareProposalForApply,
  removeProposalMember,
  squadBotMatchesReuseRule,
  updateProposalMember,
  validateSquadProposal
} from './squad-manager-model'
import {
  buildFallbackTurn,
  interpretBootstrap,
  resolveSendFailure
} from './squad-manager-chat-session'
import { sanitizeSquadMessage } from './squad-manager-errors'
import {
  clearFallbackMessages,
  markSquadProposalApplied,
  readFallbackMessages,
  uiMessageFromHistory,
  writeFallbackMessages
} from './squad-manager-messages'

const PROJECT_IDS = new Set(['proj-1'])

const localBot = {
  id: 'bot-pm',
  name: '产品经理',
  hostId: 'local',
  agent: 'claude',
  templateId: 'squad-pm'
} as unknown as Bot

const customRole: SquadRoleProfile = {
  id: 'custom-data-analyst',
  source: 'custom',
  name: '数据分析师',
  handle: '数据分析',
  purpose: '分析业务指标并输出洞察',
  watches: '数据看板与指标异常',
  does: '编写分析脚本，核对口径',
  reports: '向产品经理汇报分析结论',
  skills: ['status-brief'],
  defaultAgent: 'claude',
  mascot: 'A1'
}

afterEach(() => {
  clearFallbackMessages()
  localStorage.removeItem('mini-squad:squad-manager:applied-proposals:v1')
})

describe('fallback proposal', () => {
  it('builds a valid editable proposal from keyword matching and local reuse', () => {
    const proposal = buildFallbackSquadProposal({
      prompt: '我要重构订单对账服务，需要 PM、后端和测试各 1 名',
      defaultProjectId: 'proj-1',
      existingBots: [localBot]
    })
    expect(proposal.version).toBe(1)
    expect(proposal.projectId).toBe('proj-1')
    expect(proposal.groupName).toContain('重构订单对账服务')
    expect(proposal.members).toHaveLength(6)
    const selected = proposal.members.filter((member) => member.selected).map((m) => m.roleId)
    expect(selected).toEqual(['squad-pm', 'squad-backend', 'squad-qa'])
    const pm = proposal.members.find((member) => member.roleId === 'squad-pm')
    expect(pm?.staffing).toEqual({ mode: 'reuse', botId: 'bot-pm' })
    const backend = proposal.members.find((member) => member.roleId === 'squad-backend')
    expect(backend?.staffing).toEqual({ mode: 'new' })
    expect(SquadProposalSchema.safeParse(proposal).success).toBe(true)
    expect(
      validateSquadProposal(proposal, { existingBots: [localBot], projectIds: PROJECT_IDS }).valid
    ).toBe(true)
  })

  it('selects every built-in role when the prompt matches no keyword', () => {
    const proposal = buildFallbackSquadProposal({
      prompt: '帮我搭一个团队',
      defaultProjectId: 'proj-1'
    })
    expect(proposal.members.every((member) => member.selected)).toBe(true)
  })
})

describe('proposal editing and validation', () => {
  it('adds library and inline custom roles, updates and removes members', () => {
    const base = buildFallbackSquadProposal({
      prompt: '需要 PM 和后端',
      defaultProjectId: 'proj-1'
    })
    const withCustom = addMemberFromRole(base, customRole)
    expect(withCustom.members).toHaveLength(7)
    const customMember = withCustom.members.at(-1)
    expect(customMember?.roleId).toBe(customRole.id)
    expect(customMember?.customRole).toBeUndefined()
    expect(customMember?.staffing).toEqual({ mode: 'new' })

    const inline = addInlineCustomMember(
      { ...base, members: base.members.filter((m) => m.roleId !== customRole.id) },
      customRole
    )
    const inlineMember = inline.members.at(-1)
    expect(inlineMember?.customRole?.id).toBe(inlineMember?.roleId)
    expect(inlineMember?.saveRoleToLibrary).toBe(false)

    const updated = updateProposalMember(withCustom, customMember!.key, {
      name: '数据专家',
      staffing: { mode: 'reuse', botId: 'bot-pm' }
    })
    expect(updated.members.find((m) => m.key === customMember!.key)?.name).toBe('数据专家')
    const removed = removeProposalMember(updated, customMember!.key)
    expect(removed.members.find((m) => m.key === customMember!.key)).toBeUndefined()
  })

  it('deduplicates name and handle when adding a role twice', () => {
    const base = buildFallbackSquadProposal({
      prompt: '需要 PM 和后端',
      defaultProjectId: 'proj-1'
    })
    const once = addMemberFromRole(base, customRole)
    const twice = addMemberFromRole(once, customRole)
    expect(twice.members.at(-1)?.name).toBe('数据分析师 2')
    expect(twice.members.at(-1)?.handle).toBe('数据分析-2')
    expect(squadRoleProfilesFromBuiltins()).toHaveLength(6)
    expect(squadRoleProfilesFromBuiltins().some((role) => role.id === 'squad-security')).toBe(false)
  })

  it('reports missing group name, fewer than two selected, conflicts and fake reuse ids', () => {
    const base = buildFallbackSquadProposal({
      prompt: '需要 PM 和后端',
      defaultProjectId: 'proj-1'
    })
    expect(
      validateSquadProposal(
        { ...base, groupName: '   ' },
        { existingBots: [], projectIds: PROJECT_IDS }
      ).errors
    ).toContain('请输入群组名称')

    const oneSelected: SquadProposal = {
      ...base,
      members: base.members.map((member, index) => ({ ...member, selected: index === 0 }))
    }
    expect(
      validateSquadProposal(oneSelected, { existingBots: [], projectIds: PROJECT_IDS }).errors
    ).toContain('至少需要 2 名选中成员才能提交')

    const duplicate = {
      ...base,
      members: base.members.map((member, index) =>
        index === 1
          ? { ...member, name: base.members[0]!.name, handle: base.members[0]!.handle }
          : member
      )
    }
    const duplicateResult = validateSquadProposal(duplicate, {
      existingBots: [],
      projectIds: PROJECT_IDS
    })
    expect(duplicateResult.valid).toBe(false)
    expect(duplicateResult.errors.some((error) => error.includes('重复'))).toBe(true)

    const badReuse = {
      ...base,
      projectId: 'missing-project',
      members: base.members.map((member, index) =>
        index === 0 ? { ...member, staffing: { mode: 'reuse' as const, botId: 'ghost' } } : member
      )
    }
    const badReuseResult = validateSquadProposal(badReuse, {
      existingBots: [localBot],
      projectIds: PROJECT_IDS
    })
    expect(badReuseResult.valid).toBe(false)
    expect(badReuseResult.errors.some((error) => error.includes('项目不存在'))).toBe(true)
    expect(
      Object.values(badReuseResult.memberErrors).some((entry) => entry.staffing?.includes('不存在'))
    ).toBe(true)
  })

  it('matches reuse bots by template or name/handle and rejects mismatched local bots', () => {
    const base = buildFallbackSquadProposal({
      prompt: '需要 PM 和后端',
      defaultProjectId: 'proj-1'
    })
    const frontend = base.members.find((member) => member.roleId === 'squad-frontend')!
    const templateBot = {
      id: 'bot-front',
      name: '任意名字',
      hostId: 'local',
      templateId: 'squad-frontend',
      agent: 'claude'
    } as unknown as Bot
    const handleBot = {
      id: 'bot-handle',
      name: '前端',
      hostId: 'local',
      agent: 'claude'
    } as unknown as Bot
    const otherBot = {
      id: 'bot-other',
      name: '其他成员',
      hostId: 'local',
      templateId: 'other-template',
      agent: 'claude'
    } as unknown as Bot
    const remoteBot = {
      id: 'bot-remote',
      name: '前端',
      hostId: 'runtime:remote',
      templateId: 'squad-frontend',
      agent: 'claude'
    } as unknown as Bot

    expect(squadBotMatchesReuseRule(frontend, templateBot)).toBe(true)
    expect(squadBotMatchesReuseRule(frontend, handleBot)).toBe(true)
    expect(squadBotMatchesReuseRule(frontend, otherBot)).toBe(false)
    expect(squadBotMatchesReuseRule(frontend, remoteBot)).toBe(false)

    const mismatched: SquadProposal = {
      ...base,
      members: base.members.map((member) =>
        member.roleId === 'squad-frontend'
          ? { ...member, selected: true, staffing: { mode: 'reuse' as const, botId: 'bot-other' } }
          : member
      )
    }
    const result = validateSquadProposal(mismatched, {
      existingBots: [localBot, templateBot, handleBot, otherBot],
      projectIds: PROJECT_IDS
    })
    expect(result.valid).toBe(false)
    expect(
      Object.values(result.memberErrors).some((entry) => entry.staffing?.includes('不匹配'))
    ).toBe(true)

    const matched: SquadProposal = {
      ...base,
      members: base.members.map((member) =>
        member.roleId === 'squad-frontend'
          ? { ...member, selected: true, staffing: { mode: 'reuse' as const, botId: 'bot-front' } }
          : member
      )
    }
    expect(
      validateSquadProposal(matched, {
        existingBots: [localBot, templateBot, handleBot, otherBot],
        projectIds: PROJECT_IDS
      }).valid
    ).toBe(true)
  })

  it('normalizes invented project ids and prepares a schema-valid apply proposal', () => {
    const base = buildFallbackSquadProposal({
      prompt: '需要 PM 和后端',
      defaultProjectId: 'proj-1'
    })
    const withCustom = addInlineCustomMember(base, customRole)
    const member = withCustom.members.at(-1)!
    const edited = updateProposalMember(withCustom, member.key, {
      name: '  数据专家  ',
      purpose: '  分析业务指标  ',
      watches: '  ',
      skills: ['status-brief']
    })
    const prepared = prepareProposalForApply({
      ...edited,
      projectId: 'invented',
      groupName: ' 我的小队 '
    })
    expect(SquadProposalSchema.safeParse(prepared).success).toBe(true)
    expect(prepared.members.at(-1)?.name).toBe('数据专家')
    expect(prepared.members.at(-1)?.customRole?.name).toBe('数据专家')
    expect(prepared.members.at(-1)?.customRole?.id).toBe(prepared.members.at(-1)?.roleId)
    expect(prepared.members.every((member) => member.saveRoleToLibrary === false)).toBe(true)

    const normalized = normalizeIncomingProposal(
      { ...base, projectId: 'invented' },
      { projectIds: PROJECT_IDS, defaultProjectId: 'proj-1' }
    )
    expect(normalized.proposal.projectId).toBe('proj-1')
    expect(normalized.notice).toContain('AI 引用的项目不存在')

    const empty = normalizeIncomingProposal(
      { ...base, projectId: 'invented' },
      { projectIds: new Set(), defaultProjectId: '' }
    )
    expect(empty.proposal.projectId).toBe('')
    expect(empty.notice).toContain('暂无可用项目')
  })

  it('builds a custom role profile from current member edits without reusing an existing id', () => {
    const base = buildFallbackSquadProposal({
      prompt: '需要 PM 和后端',
      defaultProjectId: 'proj-1'
    })
    const withCustom = addInlineCustomMember(base, customRole)
    const member = withCustom.members.at(-1)!
    const editedMember = { ...member, name: '数据专家', purpose: '更新后的定位' }

    const fresh = memberToCustomRoleProfile(editedMember, new Set())
    expect(fresh).toMatchObject({
      id: customRole.id,
      source: 'custom',
      name: '数据专家',
      purpose: '更新后的定位',
      handle: customRole.handle,
      defaultAgent: customRole.defaultAgent,
      mascot: customRole.mascot
    })

    const collided = memberToCustomRoleProfile(editedMember, new Set([customRole.id]))
    expect(collided.id).not.toBe(customRole.id)
    expect(isValidCustomSquadRoleId(collided.id)).toBe(true)
    expect(collided.name).toBe('数据专家')

    const builtinIdTaken = memberToCustomRoleProfile(
      { ...editedMember, customRole: { ...customRole, id: 'squad-pm' }, roleId: 'squad-pm' },
      new Set()
    )
    expect(builtinIdTaken.id).not.toBe('squad-pm')
    expect(isValidCustomSquadRoleId(builtinIdTaken.id)).toBe(true)
  })

  it('matches a saved library role by content instead of id alone', () => {
    const base = buildFallbackSquadProposal({
      prompt: '需要 PM 和后端',
      defaultProjectId: 'proj-1'
    })
    const member = addInlineCustomMember(base, customRole).members.at(-1)!
    const savedRole: SquadRoleProfile = {
      ...customRole,
      watches: customRole.watches!.trim(),
      does: customRole.does!.trim(),
      reports: customRole.reports!.trim()
    }
    expect(memberRoleProfileMatches(member, savedRole)).toBe(true)
    expect(memberRoleProfileMatches({ ...member, purpose: '不同的定位' }, savedRole)).toBe(false)
    expect(memberRoleProfileMatches(member, { ...savedRole, source: 'builtin' })).toBe(false)
  })

  it('ignores AI saveRoleToLibrary flags on normalize and apply', () => {
    const base = buildFallbackSquadProposal({
      prompt: '需要 PM 和后端',
      defaultProjectId: 'proj-1'
    })
    const withCustom = addInlineCustomMember(base, customRole)
    const flagged: SquadProposal = {
      ...withCustom,
      members: withCustom.members.map((member) => ({ ...member, saveRoleToLibrary: true }))
    }
    const normalized = normalizeIncomingProposal(flagged, {
      projectIds: PROJECT_IDS,
      defaultProjectId: 'proj-1'
    })
    expect(normalized.proposal.members.every((member) => member.saveRoleToLibrary === false)).toBe(
      true
    )
    const prepared = prepareProposalForApply(flagged)
    expect(prepared.members.every((member) => member.saveRoleToLibrary === false)).toBe(true)
  })
})

describe('reply parsing and history messages', () => {
  const validProposal = buildFallbackSquadProposal({
    prompt: '需要 PM 和后端',
    defaultProjectId: 'proj-1'
  })

  it('strips a valid proposal block and keeps the natural language text', () => {
    const reply = `已为你准备好方案，请确认：\n\n${formatSquadProposalBlock(validProposal)}`
    const message = uiMessageFromHistory({
      id: 'a1',
      role: 'assistant',
      text: reply,
      createdAt: 100
    })
    expect(message.displayText).toBe('已为你准备好方案，请确认：')
    expect(message.proposal?.proposalId).toBe(validProposal.proposalId)
    expect(message.proposalError).toBeUndefined()
  })

  it('surfaces a readable error for an invalid proposal block and never throws', () => {
    const reply = '方案如下：\n\n```squad-proposal\n{"version":1,"broken":true}\n```'
    const parsed = parseSquadProposal(reply)
    expect(parsed.status).toBe('invalid')
    const message = uiMessageFromHistory({
      id: 'a2',
      role: 'assistant',
      text: reply,
      createdAt: 101
    })
    expect(message.displayText).toBe('方案如下：')
    expect(message.proposal).toBeUndefined()
    expect(message.proposalError).toContain('方案格式无效')
  })

  it('accepts host-provided proposal fields when the stored text has no fence', () => {
    const message = uiMessageFromHistory({
      id: 'a3',
      role: 'assistant',
      text: '已生成方案',
      createdAt: 102,
      proposal: validProposal,
      displayText: '已生成方案'
    })
    expect(message.proposal?.proposalId).toBe(validProposal.proposalId)
    expect(message.proposalError).toBeUndefined()
  })

  it('marks an applied proposal as applied in history and fallback storage', () => {
    const reply = `方案已生成：\n\n${formatSquadProposalBlock(validProposal)}`
    markSquadProposalApplied(validProposal.proposalId)
    const historyMessage = uiMessageFromHistory({
      id: 'a-applied',
      role: 'assistant',
      text: reply,
      createdAt: 110
    })
    expect(historyMessage.proposal).toBeUndefined()
    expect(historyMessage.proposalApplied).toBe(true)
    expect(historyMessage.displayText).toBe('方案已生成：')

    const turn = buildFallbackTurn({ text: '需要 PM 和后端', proposal: validProposal })
    writeFallbackMessages([turn.userMessage, turn.assistantMessage])
    const restored = readFallbackMessages()
    expect(restored[1]?.proposal).toBeUndefined()
    expect(restored[1]?.proposalApplied).toBe(true)
  })

  it('strips engine paths, UNC paths, control characters and caps error text', () => {
    const windows = sanitizeSquadMessage('ENOENT: C:/Users/me/.orca/roles/a.md failed')
    expect(windows).not.toContain('C:/Users')
    expect(windows).toContain('<path>')

    const unc = sanitizeSquadMessage('failed \\\\fileserver\\share\\roles\\x.md')
    expect(unc).not.toContain('fileserver')
    expect(unc).toContain('<path>')

    const posix = sanitizeSquadMessage('open /opt/service/data/secret.txt failed')
    expect(posix).not.toContain('/opt/service')
    expect(posix).toContain('<path>')

    const fileUrl = sanitizeSquadMessage('see file:///C:/secret/key.txt')
    expect(fileUrl).not.toContain('secret')

    const controlled = sanitizeSquadMessage('line1\nline2\t\u0007end')
    expect(controlled).toBe('line1 line2 end')

    const long = sanitizeSquadMessage('x'.repeat(600))
    expect(long.length).toBeLessThanOrEqual(400)
    expect(long.endsWith('…')).toBe(true)
  })

  it('persists fallback messages and drops malformed stored entries', () => {
    const turn = buildFallbackTurn({
      text: '需要 PM 和后端',
      proposal: validProposal
    })
    writeFallbackMessages([turn.userMessage, turn.assistantMessage])
    const restored = readFallbackMessages()
    expect(restored).toHaveLength(2)
    expect(restored[1]?.proposal?.proposalId).toBe(validProposal.proposalId)

    localStorage.setItem(
      'mini-squad:squad-manager:fallback:v1',
      JSON.stringify([
        { id: 'bad', role: 'assistant', displayText: 'x', createdAt: 1, proposal: { nope: true } },
        'garbage'
      ])
    )
    const sanitized = readFallbackMessages()
    expect(sanitized).toHaveLength(1)
    expect(sanitized[0]?.proposal).toBeUndefined()
  })
})

describe('chat helpers', () => {
  it('interprets unavailable status as fallback and available status with history', () => {
    const unavailable = interpretBootstrap(
      {
        available: false,
        reason: 'no_engine',
        message: '未登录 AI 引擎',
        engine: null,
        agents: [],
        defaultAgent: null,
        unavailable: {},
        sessionId: null
      },
      { sessionId: null, agent: null, messages: [] }
    )
    expect(unavailable.available).toBe(false)
    expect(unavailable.fallbackReason).toContain('未登录 AI 引擎')
    expect(unavailable.fallbackReason).toContain('关键词匹配模式')

    const proposal = buildFallbackSquadProposal({
      prompt: '需要 PM 和后端',
      defaultProjectId: 'proj-1'
    })
    const available = interpretBootstrap(
      {
        available: true,
        reason: null,
        message: null,
        engine: 'claude',
        agents: ['claude'],
        defaultAgent: 'claude',
        unavailable: {},
        sessionId: 's1'
      },
      {
        sessionId: 's1',
        agent: 'claude',
        messages: [
          { id: 'u1', role: 'user', text: '你好', createdAt: 1 },
          {
            id: 'a1',
            role: 'assistant',
            text: formatSquadProposalBlock(proposal),
            createdAt: 2
          }
        ]
      }
    )
    expect(available.available).toBe(true)
    expect(available.messages).toHaveLength(2)
    expect(available.lastProposal?.proposalId).toBe(proposal.proposalId)
  })

  it('routes no_engine failures to fallback and other failures to retryable errors', () => {
    expect(resolveSendFailure('no_engine', '无可用引擎', 'hello')).toEqual({
      kind: 'fallback',
      fallbackReason: expect.stringContaining('无可用引擎')
    })
    const failed = resolveSendFailure('turn_failed', '模型超时', 'hello')
    expect(failed.kind).toBe('error')
    if (failed.kind === 'error') {
      expect(failed.error).toEqual({ code: 'turn_failed', message: '模型超时', prompt: 'hello' })
    }
  })
})
