import { describe, expect, it } from 'vitest'
import { botTemplate, SQUAD_ROLE_PRESETS } from './bot-templates'
import {
  SQUAD_ROLE_LIMITS,
  SquadRoleIdSchema,
  SquadRoleProfileSchema,
  SquadRoleSkillSchema,
  squadRoleProfilesFromBuiltins
} from './squad-role-profile'
import {
  extractSquadProposalBlocks,
  formatSquadProposalBlock,
  parseSquadProposal,
  parseSquadProposalJson,
  SquadProposalSchema,
  type SquadProposal,
  type SquadProposalMember
} from './squad-proposal'
import {
  formatSquadRoleActionBlock,
  parseSquadRoleAction,
  SquadRoleActionSchema,
  type SquadRoleAction
} from './squad-role-action'
import { parseSquadManagerReply, stripSquadManagerBlocks } from './squad-manager-reply'

function member(overrides: Partial<SquadProposalMember> = {}): SquadProposalMember {
  return {
    key: 'pm',
    roleId: 'squad-pm',
    name: '产品经理',
    handle: 'PM',
    purpose: '拆解需求与验收',
    skills: ['spec-format'],
    agent: 'claude',
    selected: true,
    staffing: { mode: 'new' },
    ...overrides
  }
}

function validProposal(overrides: Partial<SquadProposal> = {}): SquadProposal {
  return {
    version: 1,
    proposalId: 'team-boundary-001',
    groupName: '边界测试项目群',
    projectId: 'project-1',
    members: [
      member(),
      member({ key: 'qa', roleId: 'squad-qa', name: '测试', handle: 'QA', agent: 'opencode' })
    ],
    ...overrides
  }
}

describe('squad role profile boundaries', () => {
  it('maps every built-in preset to its template fields exactly', () => {
    const profiles = squadRoleProfilesFromBuiltins()
    expect(profiles).toHaveLength(SQUAD_ROLE_PRESETS.length)
    for (const preset of SQUAD_ROLE_PRESETS) {
      const template = botTemplate(preset.templateId)
      expect(template).not.toBeNull()
      const profile = profiles.find((entry) => entry.id === preset.templateId)
      expect(profile).toEqual({
        id: preset.templateId,
        source: 'builtin',
        name: preset.defaultName,
        handle: preset.handle,
        purpose: template!.line,
        watches: template!.watches,
        does: template!.does,
        reports: template!.reports,
        skills: [...template!.skills],
        defaultAgent: preset.defaultAgent,
        mascot: template!.mascot,
        summary: preset.summary
      })
      expect(SquadRoleProfileSchema.safeParse(profile).success).toBe(true)
    }
  })

  it('enforces role id, skill name, handle and field length limits', () => {
    const base = {
      id: 'custom-role',
      source: 'custom' as const,
      name: '自定义角色',
      handle: '安全审计',
      purpose: '职责',
      skills: ['data-quality'],
      defaultAgent: 'codex' as const
    }
    expect(SquadRoleProfileSchema.safeParse(base).success).toBe(true)

    const invalidIds = [
      '',
      'a',
      'A1',
      'role name',
      'role.name',
      'role_name',
      '-role',
      'role/name',
      'role\\name',
      '..',
      '../evil',
      '..\\evil',
      'etc/x',
      'C:foo',
      '\\\\host\\share\\x',
      'con',
      'prn',
      'aux',
      'nul',
      'com1',
      'lpt9',
      'a'.repeat(65),
      '角色'
    ]
    for (const id of invalidIds) {
      expect(SquadRoleProfileSchema.safeParse({ ...base, id }).success, id).toBe(false)
    }
    expect(SquadRoleIdSchema.safeParse('ab').success).toBe(true)
    expect(SquadRoleIdSchema.safeParse(`a${'b'.repeat(63)}`).success).toBe(true)

    expect(SquadRoleProfileSchema.safeParse({ ...base, defaultModel: 'model-a' }).success).toBe(
      true
    )
    expect(
      SquadRoleProfileSchema.safeParse({ ...base, defaultModel: 'x'.repeat(257) }).success
    ).toBe(false)
    expect(SquadRoleProfileSchema.safeParse({ ...base, defaultModel: 'a\nb' }).success).toBe(false)

    const invalidHandles = ['', ' ', 'a/b', 'a\\b', 'a b', 'a@b', 'a'.repeat(33), 'a\nb']
    for (const handle of invalidHandles) {
      expect(SquadRoleProfileSchema.safeParse({ ...base, handle }).success, handle).toBe(false)
    }
    expect(SquadRoleProfileSchema.safeParse({ ...base, handle: 'PM_1-x' }).success).toBe(true)

    const invalidSkills = ['', 'a/b', '../evil', 'UPPER', 's kill', 'con', 'com1', 'a'.repeat(65)]
    for (const skill of invalidSkills) {
      expect(SquadRoleSkillSchema.safeParse(skill).success, skill).toBe(false)
    }
    expect(SquadRoleSkillSchema.safeParse('a').success).toBe(true)
    expect(SquadRoleSkillSchema.safeParse(`a${'b'.repeat(63)}`).success).toBe(true)
    expect(
      SquadRoleProfileSchema.safeParse({
        ...base,
        skills: Array.from({ length: 17 }, (_, i) => `skill-${i}`)
      }).success
    ).toBe(false)
    expect(SquadRoleProfileSchema.safeParse({ ...base, skills: ['dup', 'dup'] }).success).toBe(
      false
    )

    expect(SquadRoleProfileSchema.safeParse({ ...base, name: 'x'.repeat(65) }).success).toBe(false)
    expect(SquadRoleProfileSchema.safeParse({ ...base, name: 'x'.repeat(64) }).success).toBe(true)
    expect(SquadRoleProfileSchema.safeParse({ ...base, purpose: 'x'.repeat(1001) }).success).toBe(
      false
    )
    expect(SquadRoleProfileSchema.safeParse({ ...base, purpose: 'x'.repeat(1000) }).success).toBe(
      true
    )
    expect(SquadRoleProfileSchema.safeParse({ ...base, purpose: '第一行\n第二行' }).success).toBe(
      false
    )
    expect(SquadRoleProfileSchema.safeParse({ ...base, watches: 'x'.repeat(301) }).success).toBe(
      false
    )
    expect(SquadRoleProfileSchema.safeParse({ ...base, does: 'x'.repeat(501) }).success).toBe(false)
    expect(SquadRoleProfileSchema.safeParse({ ...base, reports: 'x'.repeat(201) }).success).toBe(
      false
    )
    expect(SquadRoleProfileSchema.safeParse({ ...base, summary: 'x'.repeat(301) }).success).toBe(
      false
    )
    expect(SquadRoleProfileSchema.safeParse({ ...base, mascot: 'ZZ' }).success).toBe(false)
    expect(SquadRoleProfileSchema.safeParse({ ...base, defaultAgent: 'unknown' }).success).toBe(
      false
    )
    expect(SquadRoleProfileSchema.safeParse({ ...base, body: 'a\0b' }).success).toBe(false)
    expect(SquadRoleProfileSchema.safeParse({ ...base, body: 'x'.repeat(4001) }).success).toBe(
      false
    )
    expect(SquadRoleProfileSchema.safeParse({ ...base, body: 'x'.repeat(4000) }).success).toBe(true)
    expect(SQUAD_ROLE_LIMITS.body).toBe(4000)
  })
})

describe('squad proposal boundary validation', () => {
  it('accepts the minimum and maximum member counts and rejects outside them', () => {
    expect(SquadProposalSchema.safeParse(validProposal()).success).toBe(true)

    const maxMembers = Array.from({ length: 12 }, (_, index) =>
      member({
        key: `m${index}`,
        roleId: 'squad-pm',
        name: `成员${index}`,
        handle: `成员${index}`
      })
    )
    expect(SquadProposalSchema.safeParse(validProposal({ members: maxMembers })).success).toBe(true)
    expect(
      SquadProposalSchema.safeParse(
        validProposal({
          members: [...maxMembers, member({ key: 'm12', name: '成员12', handle: '成员12' })]
        })
      ).success
    ).toBe(false)
    expect(SquadProposalSchema.safeParse(validProposal({ members: [member()] })).success).toBe(
      false
    )
  })

  it('rejects duplicate keys, names and handles after normalization', () => {
    const base = validProposal()
    const duplicate = (patch: Partial<SquadProposalMember>) =>
      validProposal({
        members: [
          member(),
          member({ key: 'qa', roleId: 'squad-qa', name: '测试', handle: 'QA' }),
          member(patch)
        ]
      })

    expect(
      SquadProposalSchema.safeParse(duplicate({ key: 'PM', name: '成员三', handle: '成员三' }))
        .success
    ).toBe(false)
    expect(
      SquadProposalSchema.safeParse(duplicate({ key: 'other', name: '产品经理', handle: '成员三' }))
        .success
    ).toBe(false)
    expect(
      SquadProposalSchema.safeParse(duplicate({ key: 'other', name: '成员四', handle: 'pm' }))
        .success
    ).toBe(false)
    expect(
      SquadProposalSchema.safeParse(duplicate({ key: 'other', name: '成员四', handle: 'qa' }))
        .success
    ).toBe(false)
    expect(base.members).toHaveLength(2)
  })

  it('rejects unknown properties on proposals, members, custom roles and role profiles', () => {
    const proposal = validProposal()
    expect(SquadProposalSchema.safeParse({ ...proposal, unexpected: true }).success).toBe(false)
    expect(
      SquadProposalSchema.safeParse({
        ...proposal,
        members: proposal.members.map((entry, index) =>
          index === 0 ? { ...entry, unexpected: true } : entry
        )
      }).success
    ).toBe(false)
    const custom = {
      id: 'data-engineer',
      source: 'custom' as const,
      name: '数据工程师',
      handle: '数据',
      purpose: '数据管道',
      skills: ['data-quality'],
      defaultAgent: 'codex' as const
    }
    expect(
      SquadProposalSchema.safeParse({
        ...proposal,
        members: proposal.members.map((entry, index) =>
          index === 0
            ? { ...entry, roleId: 'data-engineer', customRole: { ...custom, unexpected: true } }
            : entry
        )
      }).success
    ).toBe(false)
    expect(
      SquadRoleProfileSchema.safeParse({
        id: 'custom-role',
        source: 'custom',
        name: '自定义角色',
        handle: '自定义',
        purpose: '职责',
        skills: [],
        defaultAgent: 'claude',
        unexpected: true
      }).success
    ).toBe(false)
  })

  it('rejects fewer than two selected members regardless of total members', () => {
    const three = validProposal({
      members: [
        member({ selected: true }),
        member({ key: 'qa', name: '测试', handle: 'QA', selected: false }),
        member({ key: 'be', roleId: 'squad-backend', name: '后端', handle: 'BE', selected: false })
      ]
    })
    expect(SquadProposalSchema.safeParse(three).success).toBe(false)
    const twoSelected = validProposal({
      members: [member(), member({ key: 'qa', name: '测试', handle: 'QA', selected: false })]
    })
    expect(SquadProposalSchema.safeParse(twoSelected).success).toBe(false)
  })

  it('rejects illegal proposal ids, config fields and member values', () => {
    for (const proposalId of [
      '',
      'ab',
      '../evil',
      'a/b',
      'a b',
      'a.b',
      '-abc',
      '_abc',
      '中文',
      'a'.repeat(81)
    ]) {
      expect(SquadProposalSchema.safeParse(validProposal({ proposalId })).success, proposalId).toBe(
        false
      )
    }
    expect(SquadProposalSchema.safeParse(validProposal({ proposalId: 'a12' })).success).toBe(true)
    expect(
      SquadProposalSchema.safeParse(validProposal({ proposalId: 'a'.repeat(80) })).success
    ).toBe(true)

    expect(SquadProposalSchema.safeParse(validProposal({ groupName: '' })).success).toBe(false)
    expect(SquadProposalSchema.safeParse(validProposal({ groupName: '   ' })).success).toBe(false)
    expect(
      SquadProposalSchema.safeParse(validProposal({ groupName: 'x'.repeat(65) })).success
    ).toBe(false)
    expect(
      SquadProposalSchema.safeParse(validProposal({ groupName: 'x'.repeat(64) })).success
    ).toBe(true)
    expect(SquadProposalSchema.safeParse(validProposal({ groupName: '群\n名' })).success).toBe(
      false
    )

    expect(SquadProposalSchema.safeParse(validProposal({ projectId: '' })).success).toBe(false)
    expect(SquadProposalSchema.safeParse(validProposal({ projectId: '   ' })).success).toBe(false)
    expect(
      SquadProposalSchema.safeParse(validProposal({ projectId: 'p'.repeat(257) })).success
    ).toBe(false)
    expect(
      SquadProposalSchema.safeParse(validProposal({ projectId: 'p'.repeat(256) })).success
    ).toBe(true)

    expect(
      SquadProposalSchema.safeParse(validProposal({ groupDescription: 'd'.repeat(1001) })).success
    ).toBe(false)
    expect(
      SquadProposalSchema.safeParse(validProposal({ groupDescription: 'd'.repeat(1000) })).success
    ).toBe(true)
    expect(
      SquadProposalSchema.safeParse(validProposal({ managerSummary: 's'.repeat(2001) })).success
    ).toBe(false)
    expect(
      SquadProposalSchema.safeParse(validProposal({ managerSummary: 's'.repeat(2000) })).success
    ).toBe(true)
  })

  it('rejects invalid member agent, staffing, fields, skills and customRole relations', () => {
    const patchMember = (patch: Partial<SquadProposalMember>) =>
      validProposal({ members: [member(patch), member({ key: 'qa', name: '测试', handle: 'QA' })] })

    expect(SquadProposalSchema.safeParse(patchMember({ agent: 'unknown' as never })).success).toBe(
      false
    )
    expect(SquadProposalSchema.safeParse(patchMember({ mascot: 'ZZ' as never })).success).toBe(
      false
    )
    expect(SquadProposalSchema.safeParse(patchMember({ purpose: '' })).success).toBe(false)
    expect(SquadProposalSchema.safeParse(patchMember({ purpose: 'x'.repeat(1001) })).success).toBe(
      false
    )
    expect(SquadProposalSchema.safeParse(patchMember({ purpose: 'a\nb' })).success).toBe(false)
    expect(SquadProposalSchema.safeParse(patchMember({ watches: 'x'.repeat(301) })).success).toBe(
      false
    )
    expect(SquadProposalSchema.safeParse(patchMember({ does: 'x'.repeat(501) })).success).toBe(
      false
    )
    expect(SquadProposalSchema.safeParse(patchMember({ reports: 'x'.repeat(201) })).success).toBe(
      false
    )
    expect(SquadProposalSchema.safeParse(patchMember({ skills: ['../evil'] })).success).toBe(false)
    expect(SquadProposalSchema.safeParse(patchMember({ skills: ['con'] })).success).toBe(false)
    expect(
      SquadProposalSchema.safeParse(patchMember({ staffing: { mode: 'borrow' } as never })).success
    ).toBe(false)
    expect(
      SquadProposalSchema.safeParse(patchMember({ staffing: { mode: 'reuse', botId: '' } })).success
    ).toBe(false)

    const custom = {
      id: 'data-engineer',
      source: 'custom' as const,
      name: '数据工程师',
      handle: '数据',
      purpose: '数据管道',
      skills: ['data-quality'],
      defaultAgent: 'codex' as const
    }
    expect(
      SquadProposalSchema.safeParse(
        patchMember({ roleId: 'data-engineer', customRole: custom, saveRoleToLibrary: true })
      ).success
    ).toBe(true)
    expect(
      SquadProposalSchema.safeParse(
        patchMember({
          roleId: 'data-engineer',
          customRole: { ...custom, source: 'builtin' as never }
        })
      ).success
    ).toBe(false)
    expect(
      SquadProposalSchema.safeParse(patchMember({ roleId: 'other-role', customRole: custom }))
        .success
    ).toBe(false)
  })
})

describe('squad-proposal block extraction boundaries', () => {
  it('keeps other code fences and surrounding text in displayText', () => {
    const proposal = validProposal()
    const reply = [
      '方案说明：',
      '```ts',
      'const preview = true',
      '```',
      '',
      formatSquadProposalBlock(proposal),
      '',
      '确认后开始。'
    ].join('\n')
    const parsed = parseSquadProposal(reply)
    expect(parsed.status).toBe('ok')
    if (parsed.status !== 'ok') {
      return
    }
    expect(parsed.proposal).toEqual(proposal)
    expect(parsed.displayText).toContain('```ts\nconst preview = true\n```')
    expect(parsed.displayText).toContain('方案说明：')
    expect(parsed.displayText).toContain('确认后开始。')
    expect(parsed.displayText).not.toContain('squad-proposal')
  })

  it('accepts CRLF, uppercase fence names and indented fences', () => {
    const proposal = validProposal()
    const reply = `前言\r\n  \`\`\`Squad-Proposal  \r\n${JSON.stringify(proposal)}\r\n  \`\`\`  \r\n后记`
    const parsed = parseSquadProposal(reply)
    expect(parsed.status).toBe('ok')
    if (parsed.status !== 'ok') {
      return
    }
    expect(parsed.proposal).toEqual(proposal)
    expect(parsed.displayText).toBe('前言\n后记')
  })

  it('does not extract an inline fence mention and returns none', () => {
    const text = '示例写法 ```squad-proposal {"x":1}``` 仅说明'
    expect(extractSquadProposalBlocks(text)).toEqual({ ok: true, blocks: [], displayText: text })
    expect(parseSquadProposal(text)).toEqual({ status: 'none', displayText: text })
  })

  it('reports empty, unclosed, multiple and schema-invalid blocks with readable errors', () => {
    expect(parseSquadProposal('```squad-proposal\n\n```')).toEqual({
      status: 'invalid',
      error: 'squad-proposal 方案块为空',
      displayText: ''
    })

    const unclosed = parseSquadProposal('说明\n```squad-proposal\n{"version":1}')
    expect(unclosed.status).toBe('invalid')
    if (unclosed.status === 'invalid') {
      expect(unclosed.error).toContain('缺少结束')
      expect(unclosed.displayText).toBe('说明')
    }

    const proposal = validProposal()
    const block = formatSquadProposalBlock(proposal)
    const multiple = parseSquadProposal(`A\n${block}\nB\n${block}\nC`)
    expect(multiple.status).toBe('invalid')
    if (multiple.status === 'invalid') {
      expect(multiple.error).toContain('只能包含一个')
      expect(multiple.displayText).not.toContain('squad-proposal')
    }

    const malformed = parseSquadProposal('A\n```squad-proposal\n{not json}\n```\nB')
    expect(malformed.status).toBe('invalid')
    if (malformed.status === 'invalid') {
      expect(malformed.error).toContain('JSON 无法解析')
      expect(malformed.displayText).toBe('A\nB')
    }

    const invalidSchema = parseSquadProposalJson(
      JSON.stringify({
        ...proposal,
        members: proposal.members.map((entry) => ({ ...entry, handle: 'PM' }))
      })
    )
    expect(invalidSchema.ok).toBe(false)
    if (!invalidSchema.ok) {
      expect(invalidSchema.error).toContain('方案格式无效')
      expect(invalidSchema.error).toContain('handle')
    }

    const oneSelected = parseSquadProposalJson(
      JSON.stringify({
        ...proposal,
        members: proposal.members.map((entry, index) => ({ ...entry, selected: index === 0 }))
      })
    )
    expect(oneSelected.ok).toBe(false)
    if (!oneSelected.ok) {
      expect(oneSelected.error).toContain('至少需要选择 2 名成员')
    }
  })
})

describe('squad role action boundaries', () => {
  const customRole = {
    id: 'project-manager',
    source: 'custom' as const,
    name: '项目经理',
    handle: '项目经理',
    purpose: '负责项目排期、里程碑统筹与风险跟踪',
    skills: ['status-brief'],
    defaultAgent: 'claude' as const
  }

  const validAction = (overrides: Partial<SquadRoleAction> = {}): SquadRoleAction => ({
    version: 1,
    actionId: 'role-action-001',
    summary: '新建项目经理角色模板',
    operations: [
      { action: 'upsert', role: customRole },
      { action: 'delete', roleId: 'old-custom-role' }
    ],
    ...overrides
  })

  it('accepts valid custom/builtin upserts, rejects mismatched sources and blocks builtin deletes', () => {
    expect(SquadRoleActionSchema.safeParse(validAction()).success).toBe(true)
    expect(
      SquadRoleActionSchema.safeParse(
        validAction({ operations: [{ action: 'upsert', role: { ...customRole, id: 'squad-pm' } }] })
      ).success
    ).toBe(false)
    expect(
      SquadRoleActionSchema.safeParse(
        validAction({
          operations: [
            { action: 'upsert', role: { ...customRole, id: 'squad-pm', source: 'builtin' } }
          ]
        })
      ).success
    ).toBe(true)
    expect(
      SquadRoleActionSchema.safeParse(
        validAction({ operations: [{ action: 'delete', roleId: 'squad-pm' }] })
      ).success
    ).toBe(false)
    expect(
      SquadRoleActionSchema.safeParse(
        validAction({
          operations: [{ action: 'upsert', role: { ...customRole, source: 'builtin' as never } }]
        })
      ).success
    ).toBe(false)
    expect(
      SquadRoleActionSchema.safeParse(
        validAction({
          operations: [
            { action: 'upsert', role: customRole },
            { action: 'delete', roleId: 'project-manager' }
          ]
        })
      ).success
    ).toBe(false)
    expect(SquadRoleActionSchema.safeParse(validAction({ operations: [] })).success).toBe(false)
  })

  it('parses squad-role blocks, reports invalid blocks and strips mixed manager fences', () => {
    const action = validAction()
    const reply = `说明如下：\n\n${formatSquadRoleActionBlock(action)}\n\n请确认。`
    const parsed = parseSquadRoleAction(reply)
    expect(parsed.status).toBe('ok')
    if (parsed.status === 'ok') {
      expect(parsed.action).toEqual(action)
      expect(parsed.displayText).toBe('说明如下：\n\n请确认。')
    }

    expect(parseSquadRoleAction('```squad-role\n\n```')).toMatchObject({
      status: 'invalid',
      error: 'squad-role 角色变更块为空'
    })
    expect(parseSquadRoleAction('说明\n```squad-role\n{"version":1}')).toMatchObject({
      status: 'invalid',
      displayText: '说明'
    })
    const block = formatSquadRoleActionBlock(action)
    expect(parseSquadRoleAction(`A\n${block}\n${block}`)).toMatchObject({
      status: 'invalid',
      displayText: 'A'
    })
    expect(parseSquadRoleAction('A\n```squad-role\n{bad}\n```\nB')).toMatchObject({
      status: 'invalid',
      displayText: 'A\nB'
    })

    const combined = parseSquadManagerReply(`**总结**\n${block}\n尾巴`)
    expect(combined.displayText).toBe('**总结**\n尾巴')
    expect(combined.roleAction).toEqual(action)
    expect(stripSquadManagerBlocks('进度\n```squad-role\n{"partial":')).toBe('进度')
    expect(stripSquadManagerBlocks('进度\n```squad-proposal\n{"partial":')).toBe('进度')
  })
})
