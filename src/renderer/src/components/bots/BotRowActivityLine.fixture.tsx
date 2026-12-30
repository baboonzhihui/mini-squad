import { defineFixture } from '../../component-fixtures/component-fixture'
import { i18n, loadRendererUiLanguage } from '@/i18n/i18n'
import { useAppStore } from '@/store'
import { useTranslate } from '@/i18n/use-translate'
import { buildWorktreeAgentRows } from '@/components/sidebar/workspace-card/activity/worktree-agent-rows'
import { chatPaneKey } from '../../../../shared/agent-session/view/chat-pane-address'
import { selectBotRowLine, type BotRowLine } from './bot-row-activity-line'
import { BotRowLineText } from './BotRowActivityLine'

const LINES: { id: string; line: BotRowLine }[] = [
  { id: 'needs-one', line: { kind: 'needYouElsewhere', count: 1 } },
  { id: 'needs-many', line: { kind: 'needYouElsewhere', count: 21 } },
  { id: 'working', line: { kind: 'workingElsewhere', count: 3 } },
  { id: 'replying', line: { kind: 'replying', place: { label: '#general', source: 'slack' } } }
]

const paint = (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => resolve()))

/** The row's second line kept mounted across a pt -> zh switch of settings.uiLanguage. */
export const languageSwitch = defineFixture({
  width: 252,
  render: () => (
    <div className="flex flex-col items-start gap-1 text-xs text-muted-foreground">
      {LINES.map(({ id, line }) => (
        <span key={id}>
          <BotRowLineText line={line} now={0} />
        </span>
      ))}
    </div>
  ),
  interact: async (frame) => {
    for (const locale of ['pt', 'zh'] as const) {
      await loadRendererUiLanguage(locale)
      // The fixture frame's I18nProvider switches i18n from the saved preference, as the app does.
      useAppStore.setState(({ settings }) =>
        settings ? { settings: { ...settings, uiLanguage: locale } } : {}
      )
      for (let attempt = 0; i18n.language !== locale && attempt < 120; attempt++) {
        await paint()
      }
      if (i18n.language !== locale) {
        throw new Error(`Fixture did not switch to ${locale}`)
      }
      await paint()
      await paint()
    }
    const state = document.createElement('p')
    state.className = 'text-xs'
    state.textContent = `Active locale: ${i18n.language}`
    frame.append(state)
  }
})

const NOW = Date.now()

const TOOL_STEPS: [string, string, string][] = [
  ['读取类命令', 'PowerShell', 'Get-ChildItem -Recurse src'],
  ['检查命令', 'PowerShell', 'pnpm test'],
  ['读普通文件', 'view_file', 'D:\\repo\\src\\system-tray.ts'],
  ['读工具说明文件', 'view_file', 'D:\\data\\agy-sessions\\s1\\mcp\\squad_1a\\todos.json'],
  ['读项目的 todos.json', 'view_file', 'D:\\repo\\todos.json']
]

function ToolStepLine({ tool, input }: { tool: string; input: string }): React.JSX.Element {
  const t = useTranslate()
  const paneKey = chatPaneKey('chat-preview')
  const rows = buildWorktreeAgentRows({
    tabs: [],
    entries: [
      {
        paneKey,
        agentType: 'claude',
        worktreeId: 'preview-home',
        state: 'working',
        prompt: '',
        updatedAt: NOW,
        stateStartedAt: NOW,
        stateHistory: [],
        toolName: tool,
        toolInput: input
      }
    ],
    now: NOW
  })
  const line = selectBotRowLine(
    { paused: false, rows, chatSessionId: 'chat-preview', links: [], waits: [], now: NOW },
    t
  )
  return <BotRowLineText line={line} now={NOW} />
}

/** The row's words for each kind of tool step, read through the sidebar's own pick, in Chinese. */
export const toolSteps = defineFixture({
  width: 420,
  render: () => (
    <div className="flex flex-col gap-2 p-3 text-xs text-muted-foreground">
      {TOOL_STEPS.map(([label, tool, input]) => (
        <div key={label} className="flex gap-3">
          <span className="w-32 shrink-0 text-foreground">{label}</span>
          <span className="min-w-0 truncate">
            <ToolStepLine tool={tool} input={input} />
          </span>
        </div>
      ))}
    </div>
  ),
  interact: async () => {
    await loadRendererUiLanguage('zh')
    useAppStore.setState(({ settings }) =>
      settings ? { settings: { ...settings, uiLanguage: 'zh' } } : {}
    )
    for (let attempt = 0; i18n.language !== 'zh' && attempt < 120; attempt++) {
      await paint()
    }
    await paint()
    await paint()
  }
})
