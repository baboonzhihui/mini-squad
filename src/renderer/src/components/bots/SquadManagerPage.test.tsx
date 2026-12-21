// @vitest-environment happy-dom

import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Bot } from '../../../../shared/bot-types'
import type { BotGroup } from '../../../../shared/bots/bot-group'
import { formatSquadProposalBlock } from '../../../../shared/bots/squad-proposal'
import {
  formatSquadRoleActionBlock,
  type SquadRoleAction
} from '../../../../shared/bots/squad-role-action'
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
  toastError: vi.fn(),
  pickerProps: null as null | {
    variant?: string
    inline?: boolean
    align?: string
    choices: string[]
    value: { agent: string; launch?: unknown }
    worktreeId?: string
    onChange: (setup: { agent: string; launch?: unknown }) => void
  }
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

vi.mock('./use-bot-agent-choices', () => ({
  useBotAgentMenu: () => ({
    model: { state: 'settled', rows: [] },
    choices: ['claude', 'codex'],
    defaultAgent: 'claude'
  })
}))

vi.mock('./BotAgentLaunchPicker', () => ({
  BotAgentLaunchPicker: (props: NonNullable<typeof mocks.pickerProps>) => {
    mocks.pickerProps = props
    return (
      <div
        data-testid="bot-agent-launch-picker"
        data-variant={props.variant}
        data-inline={String(Boolean(props.inline))}
        data-align={props.align}
        data-choices={props.choices.join(',')}
        data-value={JSON.stringify(props.value)}
      >
        <button
          type="button"
          onClick={() =>
            props.onChange({
              agent: 'codex',
              launch: { model: 'gpt-5.4', options: { effort: 'high' } }
            })
          }
        >
          切换Codex高推理
        </button>
      </div>
    )
  }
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
  mocks.pickerProps = null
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
    await screen.findByText('已有角色')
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
          createdAt: 2000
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
          createdAt: 2000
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
  it('edits every member field, toggles selection and staffing, adds/removes members and validates before apply', async () => {
    const proposal = baseProposal()
    mocks.fetchSquadManagerHistory.mockResolvedValue({
      sessionId: 'session-1',
      agent: 'claude',
      messages: [
        {
          id: 'a1',
          role: 'assistant',
          text: `方案如下：\n\n${formatSquadProposalBlock(proposal)}`,
          createdAt: 1001
        }
      ]
    })
    render(<SquadManagerPage />)
    await screen.findByText('方案如下：')
    const rowOf = (name: string): HTMLElement =>
      screen.getByLabelText(`选中成员 ${name}`).closest('div.rounded-xl') as HTMLElement
    const confirm = (): HTMLButtonElement =>
      screen.getByRole('button', { name: /确认创建并自动拉群/ }) as HTMLButtonElement

    const pmRow = rowOf('产品经理')
    fireEvent.click(within(pmRow).getByText('职责与协作（does / watches / reports / skills）'))
    fireEvent.change(within(pmRow).getByLabelText('角色定位 purpose'), {
      target: { value: '  编辑后的定位  ' }
    })
    fireEvent.change(within(pmRow).getByLabelText('成员 handle'), { target: { value: '@lead' } })
    fireEvent.change(within(pmRow).getByLabelText('成员引擎'), { target: { value: 'codex' } })
    fireEvent.change(within(pmRow).getByLabelText('职责 does'), {
      target: { value: '编辑后的职责' }
    })
    fireEvent.change(within(pmRow).getByLabelText('关注 watches'), {
      target: { value: '编辑后的关注' }
    })
    fireEvent.change(within(pmRow).getByLabelText('汇报 reports'), {
      target: { value: '编辑后的汇报' }
    })
    fireEvent.change(within(pmRow).getByLabelText('技能 skills'), {
      target: { value: 'spec-format, incident-timeline' }
    })

    // pm starts reusing bot-pm; switching to new and back keeps it valid.
    expect((within(pmRow).getByLabelText('成员复用或新建') as HTMLSelectElement).value).toBe(
      'reuse:bot-pm'
    )
    expect(within(pmRow).getByText(/复用对象：@产品经理/)).toBeTruthy()
    fireEvent.change(within(pmRow).getByLabelText('成员复用或新建'), { target: { value: 'new' } })
    expect((within(pmRow).getByLabelText('成员复用或新建') as HTMLSelectElement).value).toBe('new')
    expect(pmRow.textContent).toContain('新建 Bot')
    fireEvent.change(within(pmRow).getByLabelText('成员复用或新建'), {
      target: { value: 'reuse:bot-pm' }
    })

    // A second 产品经理 member may only reuse the same bot-pm, which is rejected as duplicate.
    fireEvent.click(screen.getByRole('button', { name: '添加成员' }))
    const addLabel = screen.getByText('从角色库 / 内置模板选择')
    const addSection = addLabel.parentElement?.parentElement as HTMLElement
    const pmRoleButton = Array.from(addSection.querySelectorAll('button')).find(
      (button) =>
        button.textContent?.includes('@产品经理') && button.textContent.includes('产品经理')
    )
    expect(pmRoleButton).toBeTruthy()
    fireEvent.click(pmRoleButton!)
    const secondPmRow = rowOf('产品经理 2')
    const secondPmSelect = within(secondPmRow).getByLabelText('成员复用或新建') as HTMLSelectElement
    expect(Array.from(secondPmSelect.options).map((option) => option.value)).toContain(
      'reuse:bot-pm'
    )
    fireEvent.change(secondPmSelect, { target: { value: 'reuse:bot-pm' } })
    expect(screen.getAllByText(/同一个已有 Bot 不能被多名成员重复复用/).length).toBeGreaterThan(0)
    expect(confirm().disabled).toBe(true)
    fireEvent.click(within(secondPmRow).getByRole('button', { name: '删除成员 产品经理 2' }))
    await waitFor(() => expect(confirm().disabled).toBe(false))
    fireEvent.click(screen.getByRole('button', { name: '收起添加成员' }))

    // Unselecting down to one selected member blocks submit with a readable error.
    fireEvent.click(screen.getByLabelText('选中成员 后端工程师'))
    fireEvent.click(screen.getByLabelText('选中成员 数据分析师'))
    expect(confirm().disabled).toBe(true)
    expect(screen.getByText(/至少需要 2 名选中成员才能提交/)).toBeTruthy()
    fireEvent.click(screen.getByLabelText('选中成员 后端工程师'))

    // Control characters in a group name are rejected.
    const groupInput = screen.getByLabelText('群组名称')
    fireEvent.change(groupInput, { target: { value: '边界群\u0001第二行' } })
    expect(screen.getByText(/群组名称不能包含控制字符/)).toBeTruthy()
    expect(confirm().disabled).toBe(true)
    fireEvent.change(groupInput, { target: { value: ' 边界验收群 ' } })
    await waitFor(() => expect(confirm().disabled).toBe(false))

    // Delete an unselected member and add a role back from the library.
    fireEvent.click(
      within(rowOf('测试工程师')).getByRole('button', { name: '删除成员 测试工程师' })
    )
    expect(screen.queryByLabelText('选中成员 测试工程师')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /添加成员/ }))
    const qaLabel = screen.getByText('从角色库 / 内置模板选择')
    const qaSection = qaLabel.parentElement?.parentElement as HTMLElement
    const qaButton = Array.from(qaSection.querySelectorAll('button')).find(
      (button) => button.textContent?.includes('@测试') && button.textContent.includes('测试工程师')
    )
    expect(qaButton).toBeTruthy()
    fireEvent.click(qaButton!)
    expect(screen.getByLabelText('选中成员 测试工程师')).toBeTruthy()

    await act(async () => {
      fireEvent.click(confirm())
    })
    await waitFor(() => expect(mocks.applySquadProposal).toHaveBeenCalledTimes(1))
    const applied = mocks.applySquadProposal.mock.calls[0]![0] as SquadProposal
    expect(applied.groupName).toBe('边界验收群')
    const appliedPm = applied.members.find((member) => member.name === '产品经理')!
    expect(appliedPm).toMatchObject({
      handle: 'lead',
      purpose: '编辑后的定位',
      does: '编辑后的职责',
      watches: '编辑后的关注',
      reports: '编辑后的汇报',
      skills: ['spec-format', 'incident-timeline'],
      agent: 'codex',
      staffing: { mode: 'reuse', botId: 'bot-pm' }
    })
    expect(applied.members.find((member) => member.name === '后端工程师')?.staffing).toEqual({
      mode: 'new'
    })
    expect(applied.members.some((member) => member.name === '前端工程师')).toBe(true)
    expect(applied.members.find((member) => member.name === '测试工程师')?.selected).toBe(true)
    expect(applied.members.filter((member) => member.name === '测试工程师')).toHaveLength(1)
  })

  it('lists only available engines, sends with the chosen engine and renders hostile text without executing it', async () => {
    const proposal = baseProposal()
    const hostile =
      '回复 <img src=x onerror="globalThis.__xss=1"> [点我](javascript:alert(1)) <script>globalThis.__xss=2</script>'
    proposal.members[0] = {
      ...proposal.members[0]!,
      purpose: '<img src=x onerror="globalThis.__xss=3"><script>globalThis.__xss=4</script>'
    }
    mocks.fetchSquadManagerHistory.mockResolvedValue({
      sessionId: 'session-1',
      agent: 'claude',
      messages: [
        {
          id: 'u1',
          role: 'user',
          text: '帮我组个队 <img src=x onerror="globalThis.__xss=5">',
          createdAt: 1000
        },
        {
          id: 'a1',
          role: 'assistant',
          text: `${hostile}\n\n${formatSquadProposalBlock(proposal)}`,
          createdAt: 1001
        }
      ]
    })
    const { container } = render(<SquadManagerPage />)
    await waitFor(() => expect(container.textContent).toContain('点我'))
    expect(container.querySelector('img')).toBeNull()
    expect(container.querySelector('script')).toBeNull()
    expect(container.querySelector('a[href^="javascript:"]')).toBeNull()
    expect(container.querySelector('[onerror]')).toBeNull()
    expect((globalThis as { __xss?: number }).__xss).toBeUndefined()
    expect(container.textContent).toContain('<script>globalThis.__xss=2</script>')

    const picker = screen.getByTestId('bot-agent-launch-picker')
    expect(picker.getAttribute('data-variant')).toBe('switcher')
    expect(picker.getAttribute('data-inline')).toBe('true')
    expect(picker.getAttribute('data-align')).toBe('end')
    expect(picker.getAttribute('data-choices')).toBe('claude,codex')
    fireEvent.click(screen.getByRole('button', { name: '切换Codex高推理' }))
    const textarea = screen.getByPlaceholderText(/告诉管理员/) as HTMLTextAreaElement
    fireEvent.change(textarea, { target: { value: '测试引擎切换' } })
    fireEvent.click(screen.getByRole('button', { name: '发送建队需求' }))
    await waitFor(() => expect(mocks.subscribeSquadManagerSend).toHaveBeenCalledTimes(1))
    expect(mocks.subscribeSquadManagerSend.mock.calls[0]![0]).toEqual({
      text: '测试引擎切换',
      agent: 'codex',
      launch: { model: 'gpt-5.4', options: { effort: 'high' } }
    })
  })

  it('renders Markdown formatting and lets the owner edit and confirm standalone squad-role changes', async () => {
    const roleAction: SquadRoleAction = {
      version: 1,
      actionId: 'role-pm-card-1',
      summary: '新增项目经理角色模板',
      operations: [
        {
          action: 'upsert',
          role: {
            id: 'project-manager',
            source: 'custom',
            name: '项目经理',
            handle: '项目经理',
            purpose: '负责排期统筹与风险跟踪',
            skills: ['status-brief'],
            defaultAgent: 'claude'
          }
        }
      ]
    }
    const richReply = [
      '## 角色调研结论',
      '',
      '已整理 **职责定位**（推荐引擎 `claude`，参考 [规范说明](https://example.com)）：',
      '',
      '> 项目经理负责统筹排期与风险闭环。',
      '',
      '| 维度 | 内容 |',
      '| --- | --- |',
      '| 排期 | 里程碑追踪 |',
      '',
      '```ts',
      'const role = "project-manager"',
      '```',
      '',
      formatSquadRoleActionBlock(roleAction)
    ].join('\n')
    mocks.fetchSquadManagerHistory.mockResolvedValue({
      sessionId: 'session-1',
      agent: 'claude',
      messages: [
        { id: 'u-role', role: 'user', text: '帮我新建一个项目经理的角色', createdAt: 1000 },
        { id: 'a-role', role: 'assistant', text: richReply, createdAt: 1001 }
      ]
    })

    const { container } = render(<SquadManagerPage />)
    expect(await screen.findByText('可编辑角色模板变更')).toBeTruthy()
    expect(screen.queryByText(/squad-role/)).toBeNull()
    expect(container.querySelector('h2')?.textContent).toBe('角色调研结论')
    expect(container.querySelector('strong')?.textContent).toBe('职责定位')
    expect(container.querySelector('code')?.textContent).toBe('claude')
    expect(container.querySelector('blockquote')?.textContent).toContain('统筹排期')
    expect(container.querySelector('table th')?.textContent).toBe('维度')
    expect(container.querySelector('table td')?.textContent).toBe('排期')
    expect(container.querySelector('[data-code-language="ts"]')).not.toBeNull()
    expect(screen.getByRole('button', { name: 'Copy code' })).not.toBeNull()
    expect(container.querySelector('a[href="https://example.com"]')?.textContent).toBe('规范说明')

    const purposeInput = screen.getByLabelText('角色定位')
    fireEvent.change(purposeInput, { target: { value: '负责里程碑排期与交付验收' } })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '确认保存到角色库' }))
    })
    await waitFor(() => expect(mocks.saveSquadRole).toHaveBeenCalledTimes(1))
    expect(mocks.saveSquadRole.mock.calls[0]![0]).toMatchObject({
      id: 'project-manager',
      source: 'custom',
      name: '项目经理',
      purpose: '负责里程碑排期与交付验收',
      skills: ['status-brief'],
      defaultAgent: 'claude'
    })
    await waitFor(() => expect(screen.queryByText('可编辑角色模板变更')).toBeNull())
    expect(screen.getByRole('complementary').textContent).toContain('项目经理')

    cleanup()
    render(<SquadManagerPage />)
    expect(await screen.findByText(/该角色模板变更已应用/)).toBeTruthy()
    expect(screen.queryByText('可编辑角色模板变更')).toBeNull()
  })

  it('saves a built-in role template override from a standalone administrator action', async () => {
    const roleAction: SquadRoleAction = {
      version: 1,
      actionId: 'role-builtin-pm-1',
      summary: '调整产品经理职责',
      operations: [
        {
          action: 'upsert',
          role: {
            ...builtins[0]!,
            purpose: '负责需求分析与产品验收'
          }
        }
      ]
    }
    mocks.fetchSquadManagerHistory.mockResolvedValue({
      sessionId: 'session-1',
      agent: 'claude',
      messages: [
        { id: 'u-builtin', role: 'user', text: '调整产品经理职责', createdAt: 1000 },
        {
          id: 'a-builtin',
          role: 'assistant',
          text: `已生成修改：\n\n${formatSquadRoleActionBlock(roleAction)}`,
          createdAt: 1001
        }
      ]
    })

    render(<SquadManagerPage />)
    expect(await screen.findByText('可编辑角色模板变更')).toBeTruthy()
    expect(screen.getByText('更新内置角色')).toBeTruthy()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '确认保存到角色库' }))
    })
    await waitFor(() => expect(mocks.saveSquadRole).toHaveBeenCalledTimes(1))
    expect(mocks.saveSquadRole.mock.calls[0]![0]).toMatchObject({
      id: 'squad-pm',
      source: 'builtin',
      purpose: '负责需求分析与产品验收'
    })
  })
})
