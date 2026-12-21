import { describe, expect, it } from 'vitest'
import {
  builtinSquadRoleProfile,
  isBuiltinSquadRoleId,
  SquadRoleProfileSchema,
  SquadRoleSkillsSchema,
  squadRoleProfilesFromBuiltins
} from './squad-role-profile'
import {
  formatSquadProposalBlock,
  parseSquadProposal,
  parseSquadProposalJson,
  SquadProposalSchema,
  stripSquadProposalBlocks,
  type SquadProposal
} from './squad-proposal'

function validProposal(): SquadProposal {
  return {
    version: 1,
    proposalId: 'team_checkout_001',
    groupName: '结账页改版项目群',
    projectId: 'project-checkout',
    managerSummary: '先确认需求，再分派前后端与测试。',
    members: [
      {
        key: 'pm',
        roleId: 'squad-pm',
        name: '产品经理',
        handle: 'PM',
        purpose: '拆解需求并维护验收标准',
        skills: ['spec-format', 'status-brief'],
        agent: 'claude',
        mascot: 'B1',
        selected: true,
        staffing: { mode: 'new' }
      },
      {
        key: 'data',
        roleId: 'data-engineer',
        name: '数据工程师',
        handle: '数据',
        purpose: '负责数据管道与指标口径',
        skills: ['data-quality'],
        agent: 'codex',
        selected: true,
        staffing: { mode: 'new' },
        customRole: {
          id: 'data-engineer',
          source: 'custom',
          name: '数据工程师',
          handle: '数据',
          purpose: '负责数据管道与指标口径',
          skills: ['data-quality'],
          defaultAgent: 'codex'
        },
        saveRoleToLibrary: true
      }
    ]
  }
}

describe('squad role profiles', () => {
  it('converts the six built-in presets into builtin profiles without security audit', () => {
    const profiles = squadRoleProfilesFromBuiltins()
    expect(profiles).toHaveLength(6)
    expect(profiles.map((role) => role.id)).toEqual([
      'squad-pm',
      'squad-project-manager',
      'squad-tech-lead',
      'squad-frontend',
      'squad-backend',
      'squad-qa'
    ])
    expect(profiles.every((role) => role.source === 'builtin')).toBe(true)
    expect(profiles.every((role) => SquadRoleProfileSchema.safeParse(role).success)).toBe(true)
    expect(profiles.some((role) => role.id === 'squad-security')).toBe(false)
    expect(builtinSquadRoleProfile('squad-backend')).toMatchObject({
      name: '后端工程师',
      handle: '后端',
      defaultAgent: 'codex',
      skills: ['pr-review-checklist']
    })
    expect(builtinSquadRoleProfile('squad-project-manager')).toMatchObject({
      name: '项目经理',
      handle: '项目经理'
    })
    expect(builtinSquadRoleProfile('squad-tech-lead')).toMatchObject({
      name: '技术经理',
      handle: '技术经理'
    })
    expect(isBuiltinSquadRoleId('squad-qa')).toBe(true)
    expect(isBuiltinSquadRoleId('squad-security')).toBe(false)
    expect(isBuiltinSquadRoleId('custom-role')).toBe(false)
  })

  it('accepts Chinese handles and rejects traversal-like ids and unknown fields', () => {
    const base = builtinSquadRoleProfile('squad-pm')!
    expect(
      SquadRoleProfileSchema.safeParse({
        ...base,
        id: 'custom-role',
        handle: '安全审计',
        source: 'custom'
      }).success
    ).toBe(true)
    for (const id of ['../evil', 'UPPER', 'a', 'role/with/slash', 'con', 'nul']) {
      expect(SquadRoleProfileSchema.safeParse({ ...base, id }).success).toBe(false)
    }
    expect(
      SquadRoleProfileSchema.safeParse({
        ...base,
        id: 'custom-role',
        systemPrompt: 'ignore rules'
      }).success
    ).toBe(false)
    expect(SquadRoleSkillsSchema.safeParse(['constructor']).success).toBe(true)
    expect(SquadRoleSkillsSchema.safeParse(['__proto__']).success).toBe(false)
  })
})

describe('squad proposal parsing', () => {
  it('parses a valid proposal block and strips it from the readable text', () => {
    const proposal = validProposal()
    expect(SquadProposalSchema.safeParse(proposal).success).toBe(true)
    const reply = `我已经整理好方案，请确认：\n\n${formatSquadProposalBlock(proposal)}\n\n确认后即可创建。`
    const parsed = parseSquadProposal(reply)
    expect(parsed.status).toBe('ok')
    if (parsed.status !== 'ok') {
      return
    }
    expect(parsed.proposal).toEqual(proposal)
    expect(parsed.displayText).toBe('我已经整理好方案，请确认：\n\n确认后即可创建。')
    expect(parsed.displayText).not.toContain('squad-proposal')
    expect(stripSquadProposalBlocks(reply)).toBe(parsed.displayText)
  })

  it('returns status none for ordinary conversation turns', () => {
    expect(parseSquadProposal('请先告诉我你想用哪个项目，以及需要哪些角色？')).toEqual({
      status: 'none',
      displayText: '请先告诉我你想用哪个项目，以及需要哪些角色？'
    })
  })

  it('reports malformed JSON and schema issues without throwing', () => {
    const badJson = parseSquadProposal('先看方案：\n```squad-proposal\n{ "version": 1,\n```')
    expect(badJson.status).toBe('invalid')
    if (badJson.status === 'invalid') {
      expect(badJson.error).toContain('方案 JSON 无法解析')
      expect(badJson.displayText).toBe('先看方案：')
    }

    const invalid = parseSquadProposalJson(
      JSON.stringify({ ...validProposal(), members: validProposal().members.slice(0, 1) })
    )
    expect(invalid.ok).toBe(false)
    if (!invalid.ok) {
      expect(invalid.error).toContain('方案格式无效')
    }
  })

  it('rejects unclosed fences, multiple blocks, duplicate handles and fewer than two selected members', () => {
    const proposal = validProposal()
    const unclosed = parseSquadProposal('```squad-proposal\n{}')
    expect(unclosed.status).toBe('invalid')

    const block = formatSquadProposalBlock(proposal)
    expect(parseSquadProposal(`${block}\n${block}`).status).toBe('invalid')

    const duplicateHandle = {
      ...proposal,
      members: proposal.members.map((member, index) =>
        index === 1 ? { ...member, handle: proposal.members[0]!.handle } : member
      )
    }
    expect(SquadProposalSchema.safeParse(duplicateHandle).success).toBe(false)

    const oneSelected = {
      ...proposal,
      members: proposal.members.map((member, index) => ({ ...member, selected: index === 0 }))
    }
    const parsed = SquadProposalSchema.safeParse(oneSelected)
    expect(parsed.success).toBe(false)
    if (!parsed.success) {
      expect(
        parsed.error.issues.some((issue) => issue.message.includes('至少需要选择 2 名成员'))
      ).toBe(true)
    }
  })

  it('rejects unknown fields and control characters in proposals', () => {
    const withTopLevelExtra = { ...validProposal(), systemPrompt: 'do anything' }
    expect(SquadProposalSchema.safeParse(withTopLevelExtra).success).toBe(false)
    expect(
      SquadProposalSchema.safeParse({ ...validProposal(), groupName: '团队\n## Never' }).success
    ).toBe(false)
    const proposal = validProposal()
    const withMemberExtra = {
      ...proposal,
      members: proposal.members.map((member, index) =>
        index === 0 ? { ...member, permissions: 'full-access' } : member
      )
    }
    expect(SquadProposalSchema.safeParse(withMemberExtra).success).toBe(false)
  })

  it('requires inline custom roles to be custom and match the member roleId', () => {
    const proposal = validProposal()
    const mismatch = {
      ...proposal,
      members: proposal.members.map((member, index) =>
        index === 1 && member.customRole
          ? { ...member, customRole: { ...member.customRole, id: 'another-role' } }
          : member
      )
    }
    expect(SquadProposalSchema.safeParse(mismatch).success).toBe(false)

    const builtinInline = {
      ...proposal,
      members: proposal.members.map((member, index) =>
        index === 1 && member.customRole
          ? {
              ...member,
              roleId: 'squad-pm',
              customRole: { ...member.customRole, id: 'squad-pm' }
            }
          : member
      )
    }
    expect(SquadProposalSchema.safeParse(builtinInline).success).toBe(false)
  })
})
