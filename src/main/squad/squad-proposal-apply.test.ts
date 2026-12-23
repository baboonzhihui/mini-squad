import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installFakeAppEnvironment } from '../../../config/scripts/test-runtime/environment/vitest-host-ports-setup'
import { mascotAvatar } from '../../shared/bot-avatar'
import type { SquadProposal } from '../../shared/bots/squad-proposal'
import { BotController } from '../bots/bot-controller'
import { botHomeFolder, botsRootFolder, localBotHomeFilesystem } from '../bots/bot-home'
import { runtimeBotGroups } from '../bots/bot-group-runtime'
import type * as BotGroupRuntimeModule from '../bots/bot-group-runtime'
import { Store } from '../persistence/loading-store/store'
import { closeTestStores, createSqliteTestStore } from '../persistence/persistence-test-harness'
import { OrcaRuntimeService } from '../runtime/orca-runtime'
import { applySquadProposal, squadRoleSkillMarkdown } from './squad-proposal-apply'
import { SquadProposalStore } from './squad-proposal-store'
import { SquadRoleLibrary } from './squad-role-library'

const groupMock = vi.hoisted(() => ({
  states: new WeakMap<object, { groups: Record<string, unknown>[]; failNext: boolean }>()
}))

vi.mock('../bots/bot-group-runtime', async (importOriginal) => {
  const actual = await importOriginal<typeof BotGroupRuntimeModule>()
  const stateOf = (runtime: object) => {
    let state = groupMock.states.get(runtime)
    if (!state) {
      state = { groups: [], failNext: false }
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
          if (state.failNext) {
            state.failNext = false
            throw new Error('group create failed')
          }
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
        },
        __failNextCreate: () => {
          state.failNext = true
        }
      }
    }
  }
})

type GroupControl = { __failNextCreate: () => void }

function proposalFixture(): SquadProposal {
  return {
    version: 1,
    proposalId: 'team_apply_001',
    groupName: '结账页改版项目群',
    projectId: 'project-checkout',
    members: [
      {
        key: 'pm',
        roleId: 'squad-pm',
        name: '产品经理',
        handle: 'PM',
        purpose: '负责需求分析、PRD、验收标准与产品验收',
        skills: ['spec-format'],
        agent: 'claude',
        mascot: 'B1',
        selected: true,
        staffing: { mode: 'reuse', botId: 'bot-existing' }
      },
      {
        key: 'data',
        roleId: 'data-engineer',
        name: '数据工程师',
        handle: '数据',
        purpose: '负责数据管道、指标口径与数据质量',
        watches: '数据同步任务与指标异动',
        does: '设计并维护数据同步与校验任务',
        reports: '在项目群汇报数据质量与阻塞项',
        skills: ['data-quality'],
        agent: 'codex',
        defaultModel: 'gpt-5.4',
        mascot: 'M1',
        selected: true,
        staffing: { mode: 'new' },
        customRole: {
          id: 'data-engineer',
          source: 'custom',
          name: '数据工程师',
          handle: '数据',
          purpose: '负责数据管道、指标口径与数据质量',
          skills: ['data-quality'],
          defaultAgent: 'codex',
          body: '维护指标字典并检查每日数据质量'
        },
        saveRoleToLibrary: true
      }
    ]
  }
}

let root = ''

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'squad-apply-'))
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
  return { store, runtime, bots, library, proposals }
}

describe('applySquadProposal', () => {
  it('keeps system-owned bots out of ordinary lists and rosters', async () => {
    const { bots } = makeRuntime()
    const manager = await bots.create(
      { name: 'Squad 管理员', agent: 'claude' },
      { systemRole: 'squad-manager' }
    )
    expect(bots.list()).toEqual([])
    expect(bots.systemBot('squad-manager')?.id).toBe(manager.id)
    expect((await bots.roster()).map((entry) => entry.id)).not.toContain(manager.id)
    const ordinary = await bots.create({ name: '产品经理', agent: 'claude' })
    expect(bots.list().map((bot) => bot.id)).toEqual([ordinary.id])
    expect(bots.listAll().map((bot) => bot.id)).toContain(manager.id)
  })

  it('creates a custom-role bot with SOUL.md and skills, reuses an existing bot, binds the project, and is idempotent', async () => {
    const { runtime, bots, library, proposals } = makeRuntime()
    const existing = await bots.create(
      {
        name: 'Existing PM',
        agent: 'claude',
        projectId: 'project-checkout'
      },
      { templateId: 'squad-pm' }
    )
    const proposal = proposalFixture()
    proposal.members[0] = {
      ...proposal.members[0]!,
      staffing: { mode: 'reuse', botId: existing.id }
    }
    const options = { roleLibrary: library, proposalStore: proposals }

    const first = await applySquadProposal(runtime, proposal, options)
    expect(first.created).toBe(1)
    expect(first.reused).toBe(1)
    expect(first.group).toMatchObject({
      id: 'group-1',
      name: '结账页改版项目群',
      projectId: 'project-checkout'
    })
    expect(first.group.members.map((member) => member.botId)).toEqual([
      existing.id,
      first.botIds[1]
    ])
    expect(await library.get('data-engineer')).toMatchObject({ source: 'custom' })

    const createdBot = bots.list().find((bot) => bot.id === first.botIds[1])
    expect(createdBot).toBeDefined()
    expect(createdBot).toMatchObject({
      name: '数据工程师',
      agent: 'codex',
      launch: { model: 'gpt-5.4' },
      avatar: mascotAvatar('M1'),
      projectId: 'project-checkout'
    })
    const home = botHomeFolder(createdBot!, botsRootFolder())
    const soul = readFileSync(join(home, 'SOUL.md'), 'utf8')
    expect(soul).toContain('负责数据管道、指标口径与数据质量')
    expect(soul).toContain('数据同步任务与指标异动')
    expect(soul).toContain('设计并维护数据同步与校验任务')
    expect(soul).toContain('在项目群汇报数据质量与阻塞项')
    expect(soul).toContain('迷你特战队协作规范')
    const skill = readFileSync(join(home, 'skills', 'data-quality', 'SKILL.md'), 'utf8')
    expect(skill).toContain('name: data-quality')
    expect(skill).toContain('维护指标字典并检查每日数据质量')

    const second = await applySquadProposal(runtime, proposal, {
      roleLibrary: library,
      proposalStore: new SquadProposalStore(join(root, 'proposals'))
    })
    expect(second.created).toBe(0)
    expect(second.reused).toBe(2)
    expect(second.group.id).toBe(first.group.id)
    expect(second.botIds).toEqual(first.botIds)
    expect(bots.list()).toHaveLength(2)
  })

  it('resumes safely after group creation fails without duplicating bots or groups', async () => {
    const { runtime, bots, library, proposals } = makeRuntime()
    const proposal = proposalFixture()
    proposal.members[0] = {
      ...proposal.members[0]!,
      staffing: { mode: 'new' }
    }
    const options = { roleLibrary: library, proposalStore: proposals }
    ;(runtimeBotGroups(runtime) as unknown as GroupControl).__failNextCreate()

    await expect(applySquadProposal(runtime, proposal, options)).rejects.toThrow(
      /创建项目群失败：group create failed/
    )
    expect(bots.list()).toHaveLength(2)

    const retried = await applySquadProposal(runtime, proposal, options)
    expect(retried.created).toBe(0)
    expect(retried.reused).toBe(2)
    expect(retried.botIds).toHaveLength(2)
    expect(bots.list()).toHaveLength(2)
    expect(retried.group.id).toBe('group-1')
    expect(
      (runtimeBotGroups(runtime) as unknown as { store: { list: () => unknown[] } }).store.list()
    ).toHaveLength(1)
  })

  it('rejects missing project, missing reused bot and missing role with readable errors before creating anything', async () => {
    const { runtime, bots, library, proposals } = makeRuntime()
    const options = { roleLibrary: library, proposalStore: proposals }
    const proposal = proposalFixture()
    proposal.members[0] = {
      ...proposal.members[0]!,
      staffing: { mode: 'reuse', botId: 'bot-existing' }
    }

    await expect(
      applySquadProposal(
        runtime,
        { ...proposal, proposalId: 'bad_project_1', projectId: 'missing' },
        options
      )
    ).rejects.toThrow('方案绑定的项目不存在')
    await expect(applySquadProposal(runtime, proposal, options)).rejects.toThrow(
      '要复用的机器人不存在'
    )
    expect(bots.list()).toHaveLength(0)

    const missingRole = {
      ...proposal,
      proposalId: 'missing_role_1',
      members: proposal.members.map((member, index) =>
        index === 1 ? { ...member, customRole: undefined, roleId: 'ghost-role' } : member
      )
    }
    await expect(applySquadProposal(runtime, missingRole, options)).rejects.toThrow(
      '引用的角色不存在：ghost-role'
    )
    expect(bots.list()).toHaveLength(0)

    const unrelated = await bots.create({ name: 'Unrelated Bot', agent: 'claude' })
    const mismatchedReuse = {
      ...proposal,
      proposalId: 'mismatched_reuse_1',
      members: proposal.members.map((member, index) =>
        index === 0
          ? { ...member, staffing: { mode: 'reuse' as const, botId: unrelated.id } }
          : { ...member, customRole: undefined, roleId: 'squad-pm' }
      )
    }
    await expect(applySquadProposal(runtime, mismatchedReuse, options)).rejects.toThrow(
      /要复用的机器人不存在|与角色\/名称不匹配/
    )
    expect(bots.list()).toHaveLength(1)
  })

  it('rejects a different proposal that reuses an existing proposalId instead of returning the old group', async () => {
    const { runtime, bots, library, proposals } = makeRuntime()
    const options = { roleLibrary: library, proposalStore: proposals }
    const original = proposalFixture()
    original.members[0] = { ...original.members[0]!, staffing: { mode: 'new' } }
    const first = await applySquadProposal(runtime, original, options)
    expect(first.created).toBe(2)
    expect(bots.list()).toHaveLength(2)

    const changed = { ...original, groupName: '另一个项目群' }
    await expect(applySquadProposal(runtime, changed, options)).rejects.toThrow(/方案冲突/)
    expect(bots.list()).toHaveLength(2)
    const groups = (
      runtimeBotGroups(runtime) as unknown as {
        store: { list: () => { id: string; name: string }[] }
      }
    ).store.list()
    expect(groups).toHaveLength(1)
    expect(groups[0]).toMatchObject({ id: first.group.id, name: '结账页改版项目群' })
  })

  it('refuses to silently overwrite an existing custom library role from proposal apply', async () => {
    const { runtime, bots, library, proposals } = makeRuntime()
    const options = { roleLibrary: library, proposalStore: proposals }
    const existingRole = {
      id: 'data-engineer',
      source: 'custom' as const,
      name: '数据工程师',
      handle: '数据',
      purpose: '角色库中已有的人工维护角色',
      skills: ['data-quality'],
      defaultAgent: 'codex' as const
    }
    await library.save(existingRole)
    const proposal = proposalFixture()
    proposal.members[0] = { ...proposal.members[0]!, staffing: { mode: 'new' } }
    proposal.members[1] = {
      ...proposal.members[1]!,
      purpose: '被 AI 改写的新职责',
      customRole: {
        ...proposal.members[1]!.customRole!,
        purpose: '被 AI 改写的新职责'
      },
      saveRoleToLibrary: true
    }

    await expect(applySquadProposal(runtime, proposal, options)).rejects.toThrow('已存在且内容不同')
    expect(bots.list()).toHaveLength(0)
    expect(await library.get('data-engineer')).toMatchObject({
      purpose: '角色库中已有的人工维护角色'
    })
  })

  it('keeps built-in template skills and writes non-template extra skills for a template member', async () => {
    const { runtime, bots, library, proposals } = makeRuntime()
    const options = { roleLibrary: library, proposalStore: proposals }
    const proposal = proposalFixture()
    proposal.proposalId = 'builtin_extra_skill_1'
    proposal.members[0] = {
      key: 'backend',
      roleId: 'squad-backend',
      name: '后端',
      handle: '后端',
      purpose: '实现接口与数据一致性',
      skills: ['pr-review-checklist', 'extra-skill'],
      agent: 'codex',
      selected: true,
      staffing: { mode: 'new' }
    }
    proposal.members[1] = { ...proposal.members[1]!, staffing: { mode: 'new' } }

    const result = await applySquadProposal(runtime, proposal, options)
    expect(result.created).toBe(2)
    const backend = bots.list().find((bot) => bot.id === result.botIds[0])
    expect(backend).toBeDefined()
    const home = botHomeFolder(backend!, botsRootFolder())
    expect(existsSync(join(home, 'skills', 'pr-review-checklist', 'SKILL.md'))).toBe(true)
    expect(existsSync(join(home, 'skills', 'extra-skill', 'SKILL.md'))).toBe(true)
    const extra = readFileSync(join(home, 'skills', 'extra-skill', 'SKILL.md'), 'utf8')
    expect(extra).toContain('name: extra-skill')
    expect(extra).toContain('专注接口设计、核心业务逻辑、数据一致性与并发安全')
    const templateSkill = readFileSync(
      join(home, 'skills', 'pr-review-checklist', 'SKILL.md'),
      'utf8'
    )
    expect(templateSkill).toContain('name: pr-review-checklist')
  })

  it('treats Object.prototype names as ordinary generated skills', () => {
    const role = {
      id: 'custom-role',
      source: 'custom' as const,
      name: '自定义角色',
      handle: '自定义',
      purpose: '负责自定义任务',
      skills: ['constructor'],
      defaultAgent: 'codex' as const
    }
    const markdown = squadRoleSkillMarkdown(role, 'constructor')
    expect(typeof markdown).toBe('string')
    expect(markdown).toContain('name: constructor')
    expect(markdown).toContain('负责自定义任务')
  })
})
