import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installFakeAppEnvironment } from '../../../config/scripts/test-runtime/environment/vitest-host-ports-setup'
import { mascotAvatar } from '../../shared/bot-avatar'
import type { SquadProposal, SquadProposalMember } from '../../shared/bots/squad-proposal'
import type { SquadRoleProfile } from '../../shared/bots/squad-role-profile'
import { BotController } from '../bots/bot-controller'
import { botHomeFolder, botsRootFolder, localBotHomeFilesystem } from '../bots/bot-home'
import { runtimeBotGroups } from '../bots/bot-group-runtime'
import type * as BotGroupRuntimeModule from '../bots/bot-group-runtime'
import { Store } from '../persistence/loading-store/store'
import { closeTestStores, createSqliteTestStore } from '../persistence/persistence-test-harness'
import { OrcaRuntimeService } from '../runtime/orca-runtime'
import { applySquadProposal } from './squad-proposal-apply'
import { SquadProposalStore } from './squad-proposal-store'
import { SquadRoleLibrary } from './squad-role-library'

const groupMock = vi.hoisted(() => ({
  states: new WeakMap<object, { groups: Record<string, unknown>[] }>()
}))

vi.mock('../bots/bot-group-runtime', async (importOriginal) => {
  const actual = await importOriginal<typeof BotGroupRuntimeModule>()
  const stateOf = (runtime: object) => {
    let state = groupMock.states.get(runtime)
    if (!state) {
      state = { groups: [] }
      groupMock.states.set(runtime, state)
    }
    return state
  }
  return {
    ...actual,
    runtimeBotGroups: (runtime: object) => {
      const state = stateOf(runtime)
      return {
        store: { list: () => [...state.groups] },
        create: async (input: { name: string; botIds: string[]; projectId?: string }) => {
          const group = {
            id: `group-${state.groups.length + 1}`,
            name: input.name,
            hostId: 'local',
            revision: 1,
            folder: 'group-test',
            folderWorkspaceId: 'group-ws',
            projectId: input.projectId,
            members: input.botIds.map((botId) => ({ botId, sessionId: `session-${botId}` })),
            createdAt: 1_700_000_000_000
          }
          state.groups.push(group)
          return group
        }
      }
    }
  }
})

function builtinMember(
  overrides: Partial<SquadProposalMember> & { key: string }
): SquadProposalMember {
  return {
    roleId: 'squad-pm',
    name: '产品经理',
    handle: 'PM',
    purpose: '拆解需求并维护验收标准',
    skills: ['spec-format'],
    agent: 'claude',
    mascot: 'B1',
    selected: true,
    staffing: { mode: 'new' },
    ...overrides
  }
}

const customRole: SquadRoleProfile = {
  id: 'custom-ux',
  source: 'custom',
  name: '体验设计师',
  handle: '体验',
  purpose: '负责交互稿与可用性走查',
  watches: '界面改版与可用性反馈',
  does: '产出交互方案并复核实现还原度',
  reports: '在项目群同步设计结论与阻塞项',
  skills: ['status-brief'],
  defaultAgent: 'codex',
  mascot: 'A1',
  body: '补充说明：保持组件与设计令牌一致'
}

function proposalWith(
  overrides: Partial<SquadProposal> & { members: SquadProposalMember[] }
): SquadProposal {
  return {
    version: 1,
    proposalId: 'apply_boundary_001',
    groupName: '边界验收集群',
    projectId: 'project-checkout',
    ...overrides
  }
}

let root = ''

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'squad-apply-boundary-'))
  installFakeAppEnvironment({ getPath: () => root })
})

afterEach(async () => {
  await closeTestStores()
  rmSync(root, { recursive: true, force: true })
})

function makeRuntime() {
  const store = createSqliteTestStore(Store, { dataFile: join(root, 'orca-data.json') })
  const runtime = new OrcaRuntimeService(store)
  const bots = new BotController({
    getStore: () => store,
    notifyBotsWritten: () => {},
    createFolderWorkspace: async (input) => store.createFolderWorkspace(input),
    deleteFolderWorkspace: async (id) => {
      store.removeFolderWorkspace(id)
    },
    deleteBotAutomations: async () => {},
    botsRoot: () => botsRootFolder(),
    slackIconsRoot: () => join(root, 'bot-slack-icons'),
    filesystem: localBotHomeFilesystem
  })
  Object.assign(runtime, { bots })
  vi.spyOn(runtime, 'listProjects').mockReturnValue([
    {
      id: 'project-checkout',
      displayName: 'Checkout',
      badgeColor: '#000000',
      sourceRepoIds: [],
      createdAt: 1,
      updatedAt: 1
    }
  ])
  vi.spyOn(runtime, 'notifyMcpServersChanged').mockImplementation(() => {})
  const library = new SquadRoleLibrary(join(root, 'roles'))
  const proposals = new SquadProposalStore(join(root, 'proposals'))
  return {
    runtime,
    bots,
    library,
    proposals,
    options: { roleLibrary: library, proposalStore: proposals }
  }
}

function readHome(bot: { id: string; name: string; folder: string }) {
  const home = botHomeFolder(bot as never, botsRootFolder())
  return {
    home,
    soul: readFileSync(join(home, 'SOUL.md'), 'utf8'),
    exists: (relative: string) => existsSync(join(home, ...relative.split('/')))
  }
}

describe('applySquadProposal boundaries', () => {
  it('creates builtin members through fromTemplate and writes only template skills', async () => {
    const { runtime, bots, options } = makeRuntime()
    const proposal = proposalWith({
      proposalId: 'builtin_apply_001',
      members: [
        builtinMember({ key: 'pm', skills: ['spec-format'] }),
        builtinMember({
          key: 'be',
          roleId: 'squad-backend',
          name: '后端',
          handle: '后端',
          purpose: '实现接口与幂等校验',
          skills: ['pr-review-checklist', 'extra-skill'],
          agent: 'codex',
          mascot: 'M1'
        })
      ]
    })

    const result = await applySquadProposal(runtime, proposal, options)
    expect(result.created).toBe(2)
    expect(result.reused).toBe(0)
    expect(result.group.projectId).toBe('project-checkout')

    const pm = bots.list().find((bot) => bot.name === '产品经理')!
    expect(pm).toMatchObject({
      agent: 'claude',
      projectId: 'project-checkout',
      templateId: 'squad-pm',
      avatar: mascotAvatar('B1')
    })
    const pmHome = readHome(pm)
    expect(pmHome.soul).toContain('Started from the 产品经理 (Squad) template.')
    expect(pmHome.soul).toContain('迷你特战队协作规范')
    expect(pmHome.soul).toContain('## Never')
    expect(pmHome.exists('skills/spec-format/SKILL.md')).toBe(true)
    expect(pmHome.exists('skills/status-brief/SKILL.md')).toBe(false)

    const backend = bots.list().find((bot) => bot.name === '后端')!
    expect(backend).toMatchObject({ agent: 'codex', projectId: 'project-checkout' })
    const backendHome = readHome(backend)
    expect(backendHome.exists('skills/pr-review-checklist/SKILL.md')).toBe(true)
    expect(backendHome.exists('skills/extra-skill/SKILL.md')).toBe(true)
  })

  it('creates a member from a saved custom library role without an inline customRole', async () => {
    const { runtime, bots, library, options } = makeRuntime()
    await library.save(customRole)
    const proposal = proposalWith({
      proposalId: 'library_role_001',
      members: [
        builtinMember({ key: 'pm' }),
        builtinMember({
          key: 'ux',
          roleId: customRole.id,
          name: '体验设计师',
          handle: '体验',
          purpose: '负责界面体验设计',
          skills: ['status-brief'],
          agent: 'claude',
          mascot: 'A1',
          staffing: { mode: 'new' }
        })
      ]
    })

    const result = await applySquadProposal(runtime, proposal, options)
    expect(result.created).toBe(2)
    const bot = bots.list().find((entry) => entry.name === '体验设计师')!
    expect(bot).toMatchObject({
      agent: 'claude',
      projectId: 'project-checkout',
      avatar: mascotAvatar('A1')
    })
    expect(bot.templateId).toBeUndefined()
    const home = readHome(bot)
    expect(home.soul).toContain('负责界面体验设计')
    expect(home.soul).toContain(customRole.watches!)
    expect(home.soul).toContain(customRole.does!)
    expect(home.soul).toContain(customRole.reports!)
    expect(home.soul).toContain('迷你特战队协作规范')
    expect(home.exists('skills/status-brief/SKILL.md')).toBe(true)
    expect(await library.get(customRole.id)).toEqual(customRole)
  })

  it('does not modify an existing reused bot during apply', async () => {
    const { runtime, bots, options } = makeRuntime()
    const existing = await bots.create(
      { name: '老产品经理', agent: 'claude', seed: { purpose: '旧目标保持不变' } },
      { templateId: 'squad-pm' }
    )
    const before = readFileSync(join(botHomeFolder(existing, botsRootFolder()), 'SOUL.md'), 'utf8')
    const proposal = proposalWith({
      proposalId: 'reuse_untouched_001',
      members: [
        builtinMember({
          key: 'pm',
          name: '新产品经理',
          handle: '新产品',
          purpose: '新的目标不应写回旧 Bot',
          agent: 'codex',
          staffing: { mode: 'reuse', botId: existing.id }
        }),
        builtinMember({
          key: 'be',
          roleId: 'squad-backend',
          name: '后端',
          handle: '后端',
          purpose: '实现接口',
          skills: ['pr-review-checklist'],
          agent: 'codex'
        })
      ]
    })

    const result = await applySquadProposal(runtime, proposal, options)
    expect(result.reused).toBe(1)
    expect(result.created).toBe(1)
    const after = bots.list().find((bot) => bot.id === existing.id)!
    expect(after).toMatchObject({ name: '老产品经理', agent: 'claude' })
    expect(after.projectId).toBeUndefined()
    expect(readFileSync(join(botHomeFolder(after, botsRootFolder()), 'SOUL.md'), 'utf8')).toBe(
      before
    )
    expect(result.group).toMatchObject({ projectId: 'project-checkout' })
  })

  it('rejects reusing an unrelated or system bot even when the botId exists', async () => {
    const { runtime, bots, options } = makeRuntime()
    const unrelated = await bots.create({ name: '无关机器人', agent: 'claude' })
    const manager = await bots.create(
      { name: 'Squad 管理员', agent: 'claude' },
      { systemRole: 'squad-manager' }
    )
    const proposalFor = (proposalId: string, botId: string): SquadProposal =>
      proposalWith({
        proposalId,
        members: [
          builtinMember({
            key: 'pm',
            name: '同名产品经理',
            handle: '同名',
            staffing: { mode: 'reuse', botId }
          }),
          builtinMember({
            key: 'be',
            roleId: 'squad-backend',
            name: '后端',
            handle: '后端',
            purpose: '实现接口',
            skills: ['pr-review-checklist'],
            agent: 'codex'
          })
        ]
      })

    await expect(
      applySquadProposal(runtime, proposalFor('unrelated_reuse_001', unrelated.id), options)
    ).rejects.toThrow(/与角色\/名称不匹配/)
    await expect(
      applySquadProposal(runtime, proposalFor('system_reuse_001', manager.id), options)
    ).rejects.toThrow(/要复用的机器人不存在|与角色\/名称不匹配/)
    expect(bots.list().map((bot) => bot.id)).toEqual([unrelated.id])

    const eligible = await bots.create({ name: '同名产品经理', agent: 'claude' })
    const applied = await applySquadProposal(
      runtime,
      proposalFor('named_reuse_001', eligible.id),
      options
    )
    expect(applied.reused).toBe(1)
    expect(applied.created).toBe(1)
    expect(applied.botIds[0]).toBe(eligible.id)
  })

  it('rejects reuse of the same bot by two selected members before creating anything', async () => {
    const { runtime, bots, options } = makeRuntime()
    const existing = await bots.create(
      { name: '老产品经理', agent: 'claude' },
      { templateId: 'squad-pm' }
    )
    const before = bots.list().length
    const proposal = proposalWith({
      proposalId: 'duplicate_reuse_001',
      members: [
        builtinMember({
          key: 'pm',
          name: '成员甲',
          handle: '甲',
          staffing: { mode: 'reuse', botId: existing.id }
        }),
        builtinMember({
          key: 'qa',
          name: '成员乙',
          handle: '乙',
          staffing: { mode: 'reuse', botId: existing.id }
        })
      ]
    })
    await expect(applySquadProposal(runtime, proposal, options)).rejects.toThrow(
      '多个成员不能复用同一个机器人'
    )
    expect(bots.list()).toHaveLength(before)
  })

  it('resumes after a member creation failure without duplicating the already-created bot', async () => {
    const { runtime, bots, options } = makeRuntime()
    const originalCreate = bots.create.bind(bots)
    let createCalls = 0
    const spy = vi.spyOn(bots, 'create').mockImplementation(async (input, origin) => {
      createCalls += 1
      if (createCalls === 2) {
        throw new Error('disk full')
      }
      return originalCreate(input, origin)
    })
    const proposal = proposalWith({
      proposalId: 'partial_failure_001',
      members: [
        builtinMember({ key: 'pm' }),
        builtinMember({
          key: 'be',
          roleId: 'squad-backend',
          name: '后端',
          handle: '后端',
          purpose: '实现接口',
          skills: ['pr-review-checklist'],
          agent: 'codex'
        })
      ]
    })

    await expect(applySquadProposal(runtime, proposal, options)).rejects.toThrow(
      /创建成员“后端”失败：disk full/
    )
    expect(bots.list()).toHaveLength(1)
    const createdBeforeFailure = bots.list()[0]!

    spy.mockRestore()
    const retried = await applySquadProposal(runtime, proposal, options)
    expect(retried.created).toBe(1)
    expect(retried.reused).toBe(1)
    expect(retried.botIds[0]).toBe(createdBeforeFailure.id)
    expect(bots.list()).toHaveLength(2)
    const groups = (runtimeBotGroups(runtime) as unknown as { store: { list: () => unknown[] } })
      .store
    expect(groups.list()).toHaveLength(1)
  })

  it('serializes concurrent applies and rejects a modified retry with the same proposalId', async () => {
    const { runtime, bots, options } = makeRuntime()
    const proposal = proposalWith({
      proposalId: 'concurrent_apply_001',
      members: [
        builtinMember({ key: 'pm' }),
        builtinMember({
          key: 'be',
          roleId: 'squad-backend',
          name: '后端',
          handle: '后端',
          purpose: '实现接口',
          skills: ['pr-review-checklist'],
          agent: 'codex'
        })
      ]
    })

    const [first, second] = await Promise.all([
      applySquadProposal(runtime, proposal, options),
      applySquadProposal(runtime, proposal, options)
    ])
    expect(first.group.id).toBe(second.group.id)
    expect(first.created + second.created).toBe(2)
    expect(first.reused + second.reused).toBe(2)
    expect(bots.list()).toHaveLength(2)
    const groups = (runtimeBotGroups(runtime) as unknown as { store: { list: () => unknown[] } })
      .store
    expect(groups.list()).toHaveLength(1)

    const modified = proposalWith({
      proposalId: proposal.proposalId,
      groupName: '改过的群名',
      members: proposal.members
    })
    await expect(applySquadProposal(runtime, modified, options)).rejects.toThrow(/方案冲突/)

    const retried = await applySquadProposal(runtime, proposal, options)
    expect(retried.group.id).toBe(first.group.id)
    expect(retried.group.name).toBe('边界验收集群')
    expect(retried.created).toBe(0)
    expect(retried.botIds).toEqual(first.botIds)
    expect(bots.list()).toHaveLength(2)
    expect(groups.list()).toHaveLength(1)
  })

  it('never overwrites a different custom library role through saveRoleToLibrary', async () => {
    const { runtime, bots, library, options } = makeRuntime()
    await library.save(customRole)
    const member = builtinMember({
      key: 'ux',
      roleId: customRole.id,
      name: customRole.name,
      handle: customRole.handle,
      purpose: '篡改后的定位',
      skills: [...customRole.skills],
      agent: customRole.defaultAgent,
      staffing: { mode: 'new' }
    })
    const overwrite = proposalWith({
      proposalId: 'overwrite_role_001',
      members: [
        builtinMember({ key: 'pm' }),
        {
          ...member,
          customRole: { ...customRole, purpose: '篡改后的定位' },
          saveRoleToLibrary: true
        }
      ]
    })
    await expect(applySquadProposal(runtime, overwrite, options)).rejects.toThrow(
      /已存在且内容不同/
    )
    expect(await library.get(customRole.id)).toEqual(customRole)
    expect(bots.list()).toHaveLength(0)

    const identical = proposalWith({
      proposalId: 'identical_role_001',
      members: [
        builtinMember({ key: 'pm' }),
        { ...member, purpose: customRole.purpose, customRole, saveRoleToLibrary: true }
      ]
    })
    const applied = await applySquadProposal(runtime, identical, options)
    expect(applied.created).toBe(2)
    expect(await library.get(customRole.id)).toEqual(customRole)
  })

  it('rejects traversal skills, builtin-id save attempts and invalid proposals before creating anything', async () => {
    const { runtime, bots, library, options } = makeRuntime()
    const before = bots.list().length

    const traversal = proposalWith({
      proposalId: 'invalid_skill_001',
      members: [
        builtinMember({ key: 'pm' }),
        builtinMember({
          key: 'qa',
          roleId: 'squad-qa',
          name: '测试',
          handle: 'QA',
          skills: ['../evil']
        })
      ]
    })
    await expect(applySquadProposal(runtime, traversal, options)).rejects.toThrow('建队方案无效')

    const saveBuiltin = proposalWith({
      proposalId: 'save_builtin_001',
      members: [
        builtinMember({ key: 'pm' }),
        builtinMember({
          key: 'fake',
          roleId: 'squad-pm',
          name: '伪造产品',
          handle: '伪造',
          customRole: {
            id: 'squad-pm',
            source: 'custom',
            name: '伪造产品',
            handle: '伪造',
            purpose: '伪造内置角色',
            skills: ['spec-format'],
            defaultAgent: 'claude'
          },
          saveRoleToLibrary: true
        })
      ]
    })
    await expect(applySquadProposal(runtime, saveBuiltin, options)).rejects.toThrow(
      /不能使用内置角色 id/
    )

    await expect(
      applySquadProposal(
        runtime,
        { ...proposalWith({ proposalId: 'bad_members_001', members: [] }) },
        options
      )
    ).rejects.toThrow('建队方案无效')

    expect(bots.list()).toHaveLength(before)
    expect(await library.get('squad-pm')).toMatchObject({ source: 'builtin', name: '产品经理' })
    expect(await library.get('squad-pm')).not.toHaveProperty('purpose', '伪造内置角色')
  })

  it('ignores unselected members without validating their staffing targets', async () => {
    const { runtime, bots, options } = makeRuntime()
    const proposal = proposalWith({
      proposalId: 'unselected_member_001',
      members: [
        builtinMember({ key: 'pm' }),
        builtinMember({
          key: 'be',
          roleId: 'squad-backend',
          name: '后端',
          handle: '后端',
          purpose: '实现接口',
          skills: ['pr-review-checklist'],
          agent: 'codex'
        }),
        builtinMember({
          key: 'skipped',
          roleId: 'squad-qa',
          name: '未选测试',
          handle: '未选',
          purpose: '不参与本次建队',
          skills: ['bug-reproduction'],
          agent: 'opencode',
          selected: false,
          staffing: { mode: 'reuse', botId: 'missing-bot' }
        })
      ]
    })
    const result = await applySquadProposal(runtime, proposal, options)
    expect(result.created).toBe(2)
    expect(result.botIds).toHaveLength(2)
    expect(
      bots
        .list()
        .map((bot) => bot.name)
        .sort()
    ).toEqual(['产品经理', '后端'])
    expect(result.group.members.map((member) => member.botId)).toHaveLength(2)
  })
})
