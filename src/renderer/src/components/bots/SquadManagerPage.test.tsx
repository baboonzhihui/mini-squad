// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Bot } from '../../../../shared/bot-types'
import type { BotGroup } from '../../../../shared/bots/bot-group'
import { formatSquadProposalBlock } from '../../../../shared/bots/squad-proposal'
import { squadRoleProfilesFromBuiltins } from '../../../../shared/bots/squad-role-profile'
import { addInlineCustomMember, buildFallbackSquadProposal } from './squad-manager-model'
import type { SquadProposal, SquadRoleProfile } from './squad-manager-contract'
import SquadManagerPage from './SquadManagerPage'

const mocks = vi.hoisted(() => ({
  listSquadRoles: vi.fn(),
  saveSquadRole: vi.fn(),
  deleteSquadRole: vi.fn(),
  applySquadProposal: vi.fn(),
  fetchSquadManagerStatus: vi.fn(),
  fetchSquadManagerHistory: vi.fn(),
  resetSquadManagerSession: vi.fn(),
  subscribeSquadManagerSend: vi.fn(),
  openBotGroup: vi.fn(),
  refreshBotGroups: vi.fn(),
  toastSuccess: vi.fn(),
  toastError: vi.fn()
}))

vi.mock('sonner', () => ({
  toast: { success: mocks.toastSuccess, error: mocks.toastError }
}))

vi.mock('@/lib/bot-catalog', () => ({
  useBots: () => [
    {
      id: 'bot-pm',
      name: '产品经理',
      hostId: 'local',
      agent: 'claude',
      templateId: 'squad-pm'
    }
  ]
}))

vi.mock('@/lib/bot-group-catalog', () => ({ openBotGroup: mocks.openBotGroup }))
vi.mock('@/lib/bot-group-list', () => ({ refreshBotGroups: mocks.refreshBotGroups }))

vi.mock('@/store', () => {
  const state = {
    worktreesByRepo: {},
    closeSquadManagerPage: vi.fn(),
    projects: [],
    projectHostSetups: [],
    repos: []
  }
  const useAppStore = Object.assign(
    (selector: (value: typeof state) => unknown) => selector(state),
    { getState: () => state }
  )
  return { useAppStore }
})

vi.mock('./BotProjectPicker', () => ({
  useBotHostProjects: () => [{ id: 'proj-1', displayName: '对账服务' }],
  useBotHostedAddProject: () => ({
    handleOpenAddProject: vi.fn(),
    addProjectMounted: false
  })
}))

vi.mock('@/i18n/i18n', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>()
  return {
    ...actual,
    translate: (key: string, fallback?: string, vars?: Record<string, unknown>) => {
      const template = fallback ?? key
      return vars
        ? template.replace(/\{\{(\w+)\}\}/g, (_match, name: string) => String(vars[name] ?? ''))
        : template
    }
  }
})

vi.mock('@/i18n/use-translate', () => ({
  useTranslate: () => (key: string, fallback?: string) => fallback ?? key
}))

vi.mock('./squad-manager-contract', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>()
  return {
    ...actual,
    listSquadRoles: mocks.listSquadRoles,
    saveSquadRole: mocks.saveSquadRole,
    deleteSquadRole: mocks.deleteSquadRole,
    applySquadProposal: mocks.applySquadProposal,
    fetchSquadManagerStatus: mocks.fetchSquadManagerStatus,
    fetchSquadManagerHistory: mocks.fetchSquadManagerHistory,
    resetSquadManagerSession: mocks.resetSquadManagerSession,
    subscribeSquadManagerSend: mocks.subscribeSquadManagerSend
  }
})

const builtins = squadRoleProfilesFromBuiltins()
const customRole: SquadRoleProfile = {
  id: 'custom-data-analyst',
  source: 'custom',
  name: '数据分析师',
  handle: '数据分析',
  purpose: '分析业务指标并输出洞察',
  skills: ['status-brief'],
  defaultAgent: 'codex',
  mascot: 'A1'
}

const groupFixture = {
  id: 'group-1',
  name: '新群名',
  hostId: 'local',
  revision: 1,
  createdAt: 1,
  folder: 'group-1',
  folderWorkspaceId: 'ws-1',
  replyMode: { kind: 'mentions' },
  members: []
} as unknown as BotGroup

const baseProposal = (): SquadProposal => ({
  ...addInlineCustomMember(
    buildFallbackSquadProposal({
      prompt: '需要 PM 和后端',
      defaultProjectId: 'proj-1',
      existingBots: [
        { id: 'bot-pm', name: '产品经理', hostId: 'local', agent: 'claude' } as unknown as Bot
      ]
    }),
    customRole
  ),
  proposalId: 'proposal-test-1',
  groupName: '对账服务小队'
})

type SendHandlers = {
  onFrame: (frame: unknown) => void
  onError: (error: unknown) => void
  onClose: () => void
}
let sendHandlers: SendHandlers | null = null

function availableStatus() {
  return {
    available: true,
    reason: null,
    message: null,
    engine: 'claude',
    agents: ['claude', 'codex'],
    defaultAgent: 'claude',
    unavailable: {},
    sessionId: 'session-1'
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  localStorage.clear()
  sendHandlers = null
  mocks.listSquadRoles.mockResolvedValue(builtins)
  mocks.saveSquadRole.mockImplementation(async (role: SquadRoleProfile) => ({
    ...role,
    source: 'custom'
  }))
  mocks.deleteSquadRole.mockResolvedValue(undefined)
  mocks.fetchSquadManagerStatus.mockResolvedValue(availableStatus())
  mocks.fetchSquadManagerHistory.mockResolvedValue({
    sessionId: 'session-1',
    agent: 'claude',
    messages: []
  })
  mocks.applySquadProposal.mockResolvedValue({
    group: groupFixture,
    created: 2,
    reused: 1,
    botIds: ['bot-a', 'bot-b']
  })
  mocks.refreshBotGroups.mockResolvedValue(undefined)
  mocks.openBotGroup.mockResolvedValue(undefined)
  mocks.subscribeSquadManagerSend.mockImplementation(
    async (_params: unknown, handlers: SendHandlers) => {
      sendHandlers = handlers
      return { unsubscribe: vi.fn() }
    }
  )
})

afterEach(() => {
  cleanup()
})

describe('SquadManagerPage', () => {
  it('renders history with stripped proposal text, saves a custom role template, edits and applies', async () => {
    const proposal = baseProposal()
    mocks.fetchSquadManagerHistory.mockResolvedValue({
      sessionId: 'session-1',
      agent: 'claude',
      messages: [
        { id: 'u1', role: 'user', text: '帮我组个队', createdAt: 1000 },
        {
          id: 'a1',
          role: 'assistant',
          text: `方案如下：\n\n${formatSquadProposalBlock(proposal)}`,
          createdAt: 1001
        }
      ]
    })
    render(<SquadManagerPage />)
    expect(await screen.findByText('方案如下：')).toBeTruthy()
    expect(screen.queryByText(/squad-proposal/)).toBeNull()
    expect(screen.getByText('可编辑建队方案')).toBeTruthy()
    const groupInput = screen.getByLabelText('群组名称') as HTMLInputElement
    expect(groupInput.value).toBe('对账服务小队')

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /保存为角色模板/ }))
    })
    await waitFor(() => expect(mocks.saveSquadRole).toHaveBeenCalledTimes(1))
    const savedProfile = mocks.saveSquadRole.mock.calls[0]![0] as SquadRoleProfile
    expect(savedProfile).toMatchObject({
      id: customRole.id,
      source: 'custom',
      name: customRole.name,
      handle: customRole.handle,
      purpose: customRole.purpose,
      skills: customRole.skills,
      defaultAgent: customRole.defaultAgent
    })
    await waitFor(() => expect(screen.getByRole('button', { name: /已保存为模板/ })).toBeTruthy())

    fireEvent.change(groupInput, { target: { value: '新群名' } })
    const nameInputs = screen.getAllByLabelText('成员名称') as HTMLInputElement[]
    fireEvent.change(nameInputs[0]!, { target: { value: '新前端' } })
    const confirmButton = screen.getByRole('button', { name: /确认创建并自动拉群/ })
    expect((confirmButton as HTMLButtonElement).disabled).toBe(false)

    fireEvent.change(nameInputs[1]!, { target: { value: '新前端' } })
    expect(screen.getAllByText(/重复/).length).toBeGreaterThan(0)
    expect((confirmButton as HTMLButtonElement).disabled).toBe(true)

    fireEvent.change(nameInputs[1]!, { target: { value: '新后端' } })
    await waitFor(() => expect((confirmButton as HTMLButtonElement).disabled).toBe(false))

    await act(async () => {
      fireEvent.click(confirmButton)
    })
    await waitFor(() => expect(mocks.applySquadProposal).toHaveBeenCalledTimes(1))
    const applied = mocks.applySquadProposal.mock.calls[0]![0] as SquadProposal
    expect(applied.groupName).toBe('新群名')
    expect(applied.members[0]!.name).toBe('新前端')
    expect(applied.members[1]!.name).toBe('新后端')
    expect(applied.members.at(-1)?.customRole?.id).toBe(customRole.id)
    expect(applied.members.every((member) => member.saveRoleToLibrary === false)).toBe(true)
    expect(applied).not.toHaveProperty('proposal')
    expect(mocks.refreshBotGroups).toHaveBeenCalled()
    await waitFor(() => expect(mocks.openBotGroup).toHaveBeenCalledWith(groupFixture))
    const successText = mocks.toastSuccess.mock.calls
      .map((call) => String(call[0]))
      .find((message) => message.includes('新建 2'))
    expect(successText).toContain('复用 1')
    await waitFor(() => expect(screen.queryByText('可编辑建队方案')).toBeNull())

    cleanup()
    render(<SquadManagerPage />)
    expect(await screen.findByText('方案如下：')).toBeTruthy()
    expect(screen.queryByText('可编辑建队方案')).toBeNull()
    expect(screen.getByText(/该建队方案已应用/)).toBeTruthy()
  })

  it('never reuses an existing library role id and ignores AI saveRoleToLibrary flags', async () => {
    const existingLibraryRole: SquadRoleProfile = {
      id: customRole.id,
      source: 'custom',
      name: '已有角色',
      handle: '已有角色',
      purpose: '已有定位',
      skills: ['status-brief'],
      defaultAgent: 'claude',
      mascot: 'A1'
    }
    mocks.listSquadRoles.mockResolvedValue([...builtins, existingLibraryRole])
    const proposal = baseProposal()
    const flagged: SquadProposal = {
      ...proposal,
      members: proposal.members.map((member) =>
        member.customRole ? { ...member, saveRoleToLibrary: true } : member
      )
    }
    mocks.fetchSquadManagerHistory.mockResolvedValue({
      sessionId: 'session-1',
      agent: 'claude',
      messages: [
        {
          id: 'a-collision',
          role: 'assistant',
          text: `方案如下：\n\n${formatSquadProposalBlock(flagged)}`,
          createdAt: 1001
        }
      ]
    })
    render(<SquadManagerPage />)
    expect(await screen.findByText('方案如下：')).toBeTruthy()
    expect(screen.getByText('可编辑建队方案')).toBeTruthy()
    expect(screen.getByRole('button', { name: /另存为角色模板/ })).toBeTruthy()
    expect(screen.getByText(/角色库已有同 id 角色，将另存为新模板/)).toBeTruthy()

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /另存为角色模板/ }))
    })
    await waitFor(() => expect(mocks.saveSquadRole).toHaveBeenCalledTimes(1))
    const savedProfile = mocks.saveSquadRole.mock.calls[0]![0] as SquadRoleProfile
    expect(savedProfile.id).not.toBe(customRole.id)
    expect(savedProfile.name).toBe(customRole.name)
    await waitFor(() => {
      const savedButton = screen.getByRole('button', { name: /已保存为模板/ }) as HTMLButtonElement
      expect(savedButton.disabled).toBe(true)
    })

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /确认创建并自动拉群/ }))
    })
    await waitFor(() => expect(mocks.applySquadProposal).toHaveBeenCalledTimes(1))
    const applied = mocks.applySquadProposal.mock.calls[0]![0] as SquadProposal
    const appliedCustom = applied.members.at(-1)
    expect(appliedCustom?.customRole?.id).toBe(savedProfile.id)
    expect(appliedCustom?.roleId).toBe(savedProfile.id)
    expect(appliedCustom?.saveRoleToLibrary).toBe(false)
    expect(applied.members.every((member) => member.saveRoleToLibrary === false)).toBe(true)
  })

  it('falls back to keyword mode when no AI engine is available and keeps fallback history', async () => {
    mocks.fetchSquadManagerStatus.mockResolvedValue({
      available: false,
      reason: 'no_engine',
      message: '未登录或没有可用 AI 引擎',
      engine: null,
      agents: [],
      defaultAgent: null,
      unavailable: {},
      sessionId: null
    })
    render(<SquadManagerPage />)
    expect(await screen.findByText(/已降级为关键词匹配模式/)).toBeTruthy()
    expect(screen.getByRole('button', { name: /重新检测 AI 引擎/ })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: /示例：重构订单对账服务/ }))
    expect(await screen.findByText('可编辑建队方案')).toBeTruthy()
    expect(screen.getByText('关键词降级方案 · 待确认')).toBeTruthy()
    expect(screen.getByText('非 AI 生成，仅供模板参考')).toBeTruthy()
    expect(mocks.subscribeSquadManagerSend).not.toHaveBeenCalled()
    expect(mocks.applySquadProposal).not.toHaveBeenCalled()

    cleanup()
    render(<SquadManagerPage />)
    expect(await screen.findByText(/已降级为关键词匹配模式/)).toBeTruthy()
    expect(await screen.findByText(/已根据关键词降级模式生成示例建队方案/)).toBeTruthy()
    expect(screen.getByText('可编辑建队方案')).toBeTruthy()
  })

  it('streams progress, hides partial proposal blocks, surfaces parse errors and retries failures', async () => {
    render(<SquadManagerPage />)
    expect(await screen.findByText(/你好，我是管理员/)).toBeTruthy()
    const textarea = screen.getByPlaceholderText(/告诉管理员/) as HTMLTextAreaElement
    fireEvent.change(textarea, { target: { value: '帮我组个队' } })
    fireEvent.click(screen.getByRole('button', { name: '发送建队需求' }))
    await waitFor(() => expect(mocks.subscribeSquadManagerSend).toHaveBeenCalledTimes(1))
    expect(mocks.subscribeSquadManagerSend.mock.calls[0]![0]).toEqual({
      text: '帮我组个队',
      agent: 'claude'
    })

    act(() => {
      sendHandlers!.onFrame({
        type: 'progress',
        text: '先看看项目情况\n```squad-proposal\n{"partial":'
      })
    })
    expect(screen.getByText('先看看项目情况')).toBeTruthy()
    expect(screen.queryByText(/partial/)).toBeNull()

    act(() => {
      sendHandlers!.onFrame({ type: 'error', code: 'turn_failed', message: '模型暂时不可用' })
    })
    expect(await screen.findByText(/管理员回复失败：模型暂时不可用/)).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: /重试/ }))
    await waitFor(() => expect(mocks.subscribeSquadManagerSend).toHaveBeenCalledTimes(2))
    expect(mocks.subscribeSquadManagerSend.mock.calls[1]![0]).toEqual({
      text: '帮我组个队',
      agent: 'claude'
    })
    act(() => {
      sendHandlers!.onFrame({
        type: 'done',
        sessionId: 'session-1',
        agent: 'claude',
        message: {
          id: 'a-invalid',
          role: 'assistant',
          text: '方案如下：\n```squad-proposal\n{"version":1,"broken":true}\n```',
          createdAt: Date.now()
        }
      })
    })
    expect(await screen.findByText(/方案块解析失败/)).toBeTruthy()
    expect(screen.queryByText('可编辑建队方案')).toBeNull()
  })

  it('renders a streamed proposal, keeps it after a failed apply and opens the group on retry', async () => {
    const proposal = baseProposal()
    render(<SquadManagerPage />)
    expect(await screen.findByText(/你好，我是管理员/)).toBeTruthy()
    fireEvent.change(screen.getByPlaceholderText(/告诉管理员/), {
      target: { value: '需要 PM 和后端' }
    })
    fireEvent.click(screen.getByRole('button', { name: '发送建队需求' }))
    await waitFor(() => expect(mocks.subscribeSquadManagerSend).toHaveBeenCalledTimes(1))
    act(() => {
      sendHandlers!.onFrame({ type: 'start', sessionId: 'session-1', agent: 'codex' })
      sendHandlers!.onFrame({ type: 'progress', text: '正在整理方案\n```squad-proposal\n{"a":1}' })
      sendHandlers!.onFrame({
        type: 'done',
        sessionId: 'session-1',
        agent: 'codex',
        message: {
          id: 'a-valid',
          role: 'assistant',
          text: `方案已生成：\n\n${formatSquadProposalBlock(proposal)}`,
          createdAt: Date.now()
        }
      })
    })
    expect(await screen.findByText('方案已生成：')).toBeTruthy()
    expect(screen.getByText('可编辑建队方案')).toBeTruthy()

    mocks.applySquadProposal.mockRejectedValueOnce(new Error('群组创建失败'))
    act(() => {
      fireEvent.click(screen.getByRole('button', { name: /确认创建并自动拉群/ }))
    })
    expect(await screen.findByText(/创建失败：群组创建失败/)).toBeTruthy()
    expect(screen.getByText('可编辑建队方案')).toBeTruthy()
    expect(mocks.openBotGroup).not.toHaveBeenCalled()

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: /确认创建并自动拉群/ }))
    })
    await waitFor(() => expect(mocks.applySquadProposal).toHaveBeenCalledTimes(2))
    const first = mocks.applySquadProposal.mock.calls[0]![0] as SquadProposal
    const second = mocks.applySquadProposal.mock.calls[1]![0] as SquadProposal
    expect(second.proposalId).toBe(first.proposalId)
    await waitFor(() => expect(mocks.openBotGroup).toHaveBeenCalledWith(groupFixture))
  })
})
