import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { installFakeAppEnvironment } from '../../../config/scripts/test-runtime/environment/vitest-host-ports-setup'
import type { SquadBotUpdate } from '../../shared/bots/squad-bot-action'
import type { SquadProposal } from '../../shared/bots/squad-proposal'
import { BotController } from '../bots/bot-controller'
import { botHomeFolder, botsRootFolder, localBotHomeFilesystem } from '../bots/bot-home'
import type * as BotGroupRuntimeModule from '../bots/bot-group-runtime'
import { Store } from '../persistence/loading-store/store'
import { closeTestStores, createSqliteTestStore } from '../persistence/persistence-test-harness'
import { OrcaRuntimeService } from '../runtime/orca-runtime'
import { applySquadProposal } from './squad-proposal-apply'
import { SquadProposalStore } from './squad-proposal-store'

const groupMock = vi.hoisted(() => ({
  groups: new Array<Record<string, unknown>>(),
  failNext: false
}))

vi.mock('../bots/bot-group-runtime', async (importOriginal) => {
  const actual = await importOriginal<typeof BotGroupRuntimeModule>()
  return {
    ...actual,
    runtimeBotGroups: () => ({
      store: { list: () => [...groupMock.groups] },
      create: async (input: { name: string; botIds: string[]; projectId?: string }) => {
        if (groupMock.failNext) {
          groupMock.failNext = false
          throw new Error('group create failed')
        }
        const group = {
          id: `group-${groupMock.groups.length + 1}`,
          name: input.name,
          projectId: input.projectId,
          members: input.botIds.map((botId) => ({ botId, sessionId: `session-${botId}` })),
          lead: 'initialReplyBotId' in input ? input.initialReplyBotId : undefined
        }
        groupMock.groups.push(group)
        return group
      }
    })
  }
})

function proposalFor(existingBotId: string): SquadProposal {
  return {
    version: 2,
    proposalId: 'team_apply_001',
    groupName: '结账页改版',
    projectId: 'project-checkout',
    leadKey: 'data',
    members: [
      { kind: 'existing', key: 'fe', botId: existingBotId },
      {
        kind: 'new',
        key: 'data',
        bot: {
          name: '数据分析',
          purpose: '核对指标口径',
          does: '写查询并整理结论',
          skills: ['data-quality', 'status-brief'],
          agent: 'codex',
          model: 'gpt-5.4'
        }
      }
    ]
  }
}

let root = ''

beforeEach(() => {
  groupMock.groups = []
  groupMock.failNext = false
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
  vi.spyOn(runtime, 'listProjects').mockReturnValue(
    ['project-checkout', 'project-other'].map((id) => ({
      id,
      displayName: id,
      badgeColor: '#000000',
      sourceRepoIds: [],
      createdAt: 1,
      updatedAt: 1
    }))
  )
  vi.spyOn(runtime, 'notifyMcpServersChanged').mockImplementation(() => {})
  const changed: unknown[] = []
  const options = {
    proposalStore: new SquadProposalStore(join(root, 'proposals')),
    changeBots: async (operations: readonly SquadBotUpdate[]) => {
      changed.push({ operations, groups: groupMock.groups.length })
      return operations.map(({ botId }) => ({ ok: true as const, botId, name: '' }))
    }
  }
  return {
    store,
    bots,
    changed,
    apply: (proposal: unknown) => applySquadProposal(runtime, proposal, options)
  }
}

describe('applySquadProposal', () => {
  it('makes the bots it lacks, unbound to the project, and groups them with those it has', async () => {
    const { bots, apply } = makeRuntime()
    const frontend = await bots.create({ name: '前端', agent: 'claude', skipKickoff: true })
    const result = await apply(proposalFor(frontend.id))
    expect(result).toMatchObject({ created: 1, reused: 1 })
    const made = bots.list().find((bot) => bot.name === '数据分析')
    expect(made).toMatchObject({ agent: 'codex', launch: { model: 'gpt-5.4' } })
    expect(made?.projectId).toBeUndefined()
    expect(groupMock.groups[0]).toMatchObject({
      members: [{ botId: frontend.id }, { botId: made?.id }],
      lead: made?.id
    })
    const home = botHomeFolder(made!, botsRootFolder())
    expect(readFileSync(join(home, 'SOUL.md'), 'utf8')).toContain('写查询并整理结论')
    expect(existsSync(join(home, 'skills', 'data-quality', 'SKILL.md'))).toBe(true)
  })

  it('retries after a failed group without making a bot twice, even once the card was edited', async () => {
    const { bots, apply } = makeRuntime()
    const frontend = await bots.create({ name: '前端', agent: 'claude', skipKickoff: true })
    const proposal = proposalFor(frontend.id)
    groupMock.failNext = true
    await expect(apply(proposal)).rejects.toThrow('可以直接重试')
    const edited = { ...proposal, groupName: '结账页' }
    await expect(apply(edited)).resolves.toMatchObject({ created: 0 })
    await expect(apply(edited)).resolves.toMatchObject({ created: 0 })
    expect(bots.list().map((bot) => bot.name)).toEqual(['前端', '数据分析'])
    expect(groupMock.groups).toHaveLength(1)
  })

  it('moves only the member its card moves, before the group is made', async () => {
    const { bots, changed, apply } = makeRuntime()
    const [moved, kept] = [
      await bots.create({ name: '前端', agent: 'claude', skipKickoff: true }),
      await bots.create({ name: '测试', agent: 'claude', skipKickoff: true })
    ]
    const { members, ...proposal } = proposalFor(moved.id)
    await apply({
      ...proposal,
      members: [
        { ...members[0], agent: 'codex', model: 'gpt-6-luna' },
        { kind: 'existing', key: 'qa', botId: kept.id }
      ]
    })
    const operation = { action: 'update', botId: moved.id, agent: 'codex', model: 'gpt-6-luna' }
    expect(changed).toEqual([{ operations: [operation], groups: 0 }])
  })

  it('takes a bot whose own project is gone, such as one added again under another id', async () => {
    const { bots, apply } = makeRuntime()
    const kept = await bots.create({
      name: '前端',
      agent: 'claude',
      projectId: 'repo:gone',
      skipKickoff: true
    })
    await expect(apply(proposalFor(kept.id))).resolves.toMatchObject({ created: 1, reused: 1 })
  })

  it("refuses a bot that is paused, gone, the manager itself, or carries another project's secrets", async () => {
    const { bots, apply } = makeRuntime()
    const elsewhere = await bots.create({
      name: '别的项目',
      agent: 'claude',
      projectId: 'project-other',
      skipKickoff: true
    })
    const paused = await bots.create({ name: '停着', agent: 'claude', skipKickoff: true })
    await bots.update(paused.id, { paused: true })
    const manager = await bots.create(
      { name: '管家', agent: 'claude', skipKickoff: true },
      { systemRole: 'squad-manager' }
    )
    const refusals: [string, string][] = [
      [elsewhere.id, '别的项目上'],
      [paused.id, '已暂停'],
      [manager.id, '不存在'],
      ['gone', '不存在']
    ]
    for (const [botId, why] of refusals) {
      await expect(apply(proposalFor(botId))).rejects.toThrow(why)
    }
    expect(bots.list()).toHaveLength(2)
    expect(groupMock.groups).toEqual([])
  })

  it('refuses disabled engines for new and existing bots, allows switching away, and recovers when re-enabled', async () => {
    const { store, bots, apply } = makeRuntime()
    const disabledBot = await bots.create({ name: '后端', agent: 'codex', skipKickoff: true })
    const okBot = await bots.create({ name: '前端', agent: 'claude', skipKickoff: true })
    store.updateSettings({ disabledTuiAgents: ['codex'] })

    await expect(apply(proposalFor(okBot.id))).rejects.toThrow('未安装')
    const { members, ...base } = proposalFor(disabledBot.id)
    await expect(
      apply({
        ...base,
        members: [members[0], { kind: 'existing', key: 'ok', botId: okBot.id }]
      })
    ).rejects.toThrow('未安装')
    expect(bots.list()).toHaveLength(2)
    expect(groupMock.groups).toEqual([])

    await expect(
      apply({
        ...base,
        members: [
          { ...members[0], agent: 'claude' },
          { kind: 'existing', key: 'ok', botId: okBot.id }
        ]
      })
    ).resolves.toMatchObject({ created: 0, reused: 2 })

    store.updateSettings({ disabledTuiAgents: [] })
    await expect(
      apply({
        ...base,
        proposalId: 'team_apply_reenabled',
        groupName: '恢复后建群',
        members: [members[0], { kind: 'existing', key: 'ok', botId: okBot.id }]
      })
    ).resolves.toMatchObject({ created: 0, reused: 2 })
  })
})
