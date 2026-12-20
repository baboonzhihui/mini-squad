// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { makeTestBot } from '../../../../shared/bots/bot.test-fixture'
import type { Bot } from '../../../../shared/bot-types'
import { formatBotModelDisplay } from './bot-model-summary'
import { BotGroupHeaderBar } from './BotGroupHeaderBar'
import { BotGroupMembersSection } from './BotGroupMembersSection'

const mocks = vi.hoisted(() => ({
  openBotHome: vi.fn(() => true),
  openBotHomeTab: vi.fn(async () => true),
  setBotSettingsPlace: vi.fn(),
  setRightSidebarTab: vi.fn(),
  setRightSidebarOpen: vi.fn(),
  openSettingsTarget: vi.fn(),
  openSettingsPage: vi.fn()
}))

vi.mock('@/lib/bot-home-open', () => ({
  openBotHome: mocks.openBotHome,
  openBotHomeTab: mocks.openBotHomeTab
}))
vi.mock('./settings-view/bot-settings-place', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>()
  return {
    ...actual,
    setBotSettingsPlace: mocks.setBotSettingsPlace
  }
})
vi.mock('@/store', () => ({
  useAppStore: Object.assign(
    (selector: (state: Record<string, unknown>) => unknown) =>
      selector({
        repos: [],
        worktreesByRepo: {}
      }),
    {
      getState: () => ({
        setRightSidebarTab: mocks.setRightSidebarTab,
        setRightSidebarOpen: mocks.setRightSidebarOpen,
        openSettingsTarget: mocks.openSettingsTarget,
        openSettingsPage: mocks.openSettingsPage
      })
    }
  )
}))
vi.mock('../settings/bots/use-bot-settings-model', () => ({
  useBotSettingsModel: () => ({ model: { id: 'default-id', label: 'Default Sonnet' } })
}))
vi.mock('@/runtime/native-chat/model-catalogs/model-menu-catalog-read', () => ({
  readModelMenuCatalog: vi.fn(async () => undefined)
}))
vi.mock('@/runtime/native-chat/model-catalogs/model-menu-invalidation', () => ({
  modelMenuRequestContext: () => 'ctx',
  subscribeModelMenuInvalidation: () => () => {}
}))
vi.mock('./BotAvatar', () => ({
  BotAvatar: ({ bot }: { bot: { name: string } }) => <span data-avatar={bot.name} />
}))
vi.mock('@/components/agent/icons/AgentIcon', () => ({
  AgentIcon: ({ agent }: { agent: string }) => <span data-agent-icon={agent} />
}))

function createRoleBots(): Bot[] {
  return [
    makeTestBot({
      id: 'pm',
      name: '产品经理',
      agent: 'opencode',
      launch: { model: 'opencode-go/deepseek-v4.1-flash', options: { effort: 'high' } }
    }),
    makeTestBot({
      id: 'frontend',
      name: '前端',
      agent: 'claude',
      launch: { model: 'claude-sonnet-4-6', options: { effort: 'medium', fastMode: 'true' } }
    }),
    makeTestBot({
      id: 'backend',
      name: '后端',
      agent: 'codex',
      launch: { model: 'gpt-5.4', options: { effort: 'high' } }
    }),
    makeTestBot({
      id: 'qa',
      name: '测试',
      agent: 'antigravity',
      launch: { model: 'gemini-2.5-pro-high' }
    }),
    makeTestBot({
      id: 'security',
      name: '安全审计',
      agent: 'claude'
    })
  ]
}

beforeEach(() => {
  vi.clearAllMocks()
  mocks.openBotHome.mockReturnValue(true)
})

afterEach(cleanup)

describe('formatBotModelDisplay', () => {
  it('formats explicit models, effort, fast mode, OpenCode prefix dedup, Antigravity levels, and fallback', () => {
    const codex = formatBotModelDisplay({
      agent: 'codex',
      launch: { model: 'gpt-5.4', options: { effort: 'high', fastMode: 'true' } },
      catalog: {
        origin: 'probe',
        fetchedAt: 0,
        models: [{ id: 'gpt-5.4', label: 'GPT-5.4', isDefault: false, efforts: [] }]
      },
      defaultModelCopy: 'Default model'
    })
    expect(codex.fullLabel).toBe('Codex · GPT-5.4 · High · Fast')
    expect(codex.compactLabel).toBe('GPT-5.4 · High · Fast')

    const opencode = formatBotModelDisplay({
      agent: 'opencode',
      launch: { model: 'opencode-go/deepseek-v4.1-flash', options: { effort: 'high' } },
      catalog: {
        origin: 'probe',
        fetchedAt: 0,
        models: [
          {
            id: 'opencode-go/deepseek-v4.1-flash',
            label: 'OpenCode Go / DeepSeek V4.1 Flash',
            isDefault: false,
            efforts: []
          }
        ]
      },
      defaultModelCopy: 'Default model'
    })
    expect(opencode.fullLabel).toBe('OpenCode Go / DeepSeek V4.1 Flash · High')
    expect(opencode.fullLabel.toLowerCase().indexOf('opencode')).toBe(
      opencode.fullLabel.toLowerCase().lastIndexOf('opencode')
    )

    const antigravity = formatBotModelDisplay({
      agent: 'antigravity',
      launch: { model: 'gemini-2.5-pro-high' },
      catalog: {
        origin: 'probe',
        fetchedAt: 0,
        models: [{ id: 'gemini-2.5-pro', label: 'Gemini 2.5 Pro', isDefault: false, efforts: [] }]
      },
      defaultModelCopy: 'Default model'
    })
    expect(antigravity.fullLabel).toBe('Antigravity · Gemini 2.5 Pro · High')
    expect(antigravity.compactLabel).toBe('Gemini 2.5 Pro · High')

    const fallback = formatBotModelDisplay({
      agent: 'claude',
      fallbackModel: { id: 'sonnet', label: 'Sonnet 4.6' },
      defaultModelCopy: 'Default model'
    })
    expect(fallback.fullLabel).toBe('Claude Code · Sonnet 4.6')

    const defaultCopy = formatBotModelDisplay({
      agent: 'claude',
      defaultModelCopy: 'Default model'
    })
    expect(defaultCopy.fullLabel).toBe('Claude Code · Default model')
    expect(defaultCopy.compactLabel).toBe('Claude Code · Default model')
  })
})

describe('BotGroupMembersSection', () => {
  it('lists all 5 roles with models and jumps to the bot agent/model settings on click', () => {
    const roles = createRoleBots()
    render(<BotGroupMembersSection members={roles} />)

    for (const bot of roles) {
      expect(screen.getByText(bot.name)).toBeTruthy()
    }
    expect(screen.getByText('5')).toBeTruthy()
    expect(screen.queryByText(/^\+/)).toBeNull()
    expect(screen.getByText(/deepseek-v4\.1-flash/)).toBeTruthy()
    expect(screen.getByText(/Default Sonnet/)).toBeTruthy()

    const pmButton = screen.getByRole('button', { name: /产品经理/ })
    fireEvent.click(pmButton)
    expect(mocks.openBotHome).toHaveBeenCalledWith(roles[0])
    expect(mocks.setBotSettingsPlace).toHaveBeenCalledWith('panel', { botId: 'pm', page: 'agent' })
    expect(mocks.setRightSidebarTab).toHaveBeenCalledWith('bot-activity')
    expect(mocks.setRightSidebarOpen).toHaveBeenCalledWith(true)
    expect(mocks.openBotHomeTab).toHaveBeenCalledWith(roles[0])
  })
})

describe('BotGroupHeaderBar', () => {
  it('renders all 5 role pills with avatars and compact model labels and navigates on click', () => {
    const roles = createRoleBots()
    render(<BotGroupHeaderBar roomName="测试" boundBranch="main" members={roles} />)

    const strip = screen.getByTestId('bot-group-header-members')
    expect(strip.querySelectorAll('button')).toHaveLength(5)
    for (const bot of roles) {
      expect(screen.getByText(bot.name)).toBeTruthy()
    }
    fireEvent.click(screen.getByRole('button', { name: /后端/ }))
    expect(mocks.openBotHome).toHaveBeenCalledWith(roles[2])
    expect(mocks.setBotSettingsPlace).toHaveBeenCalledWith('panel', {
      botId: 'backend',
      page: 'agent'
    })
  })
})
