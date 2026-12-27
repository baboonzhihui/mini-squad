import { Zap } from 'lucide-react'
import { AgentVariantIcon } from '@/components/agent/icons/AgentVariantIcon'
import type { NewTabAgentMenuModel } from '@/components/agent/launch-menu/new-tab-agent-menu-model'
import { modelNameBesideIcon } from '../../../../shared/agent-session/options/model-name-beside-icon'
import type { BotAgent } from '../../../../shared/bot-types'
import type { BotLaunch } from '../../../../shared/bots/bot-launch'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'
import { nativeChatSessionChoiceShortLabel } from '../../../../shared/native-chat/input/session-options/native-chat-session-option-labels'
import { folderWorkspaceKey } from '../../../../shared/workspace/identity/workspace-scope'
import { sayNativeChatSessionOptionTranslated as say } from '../native-chat/session/options/controls/native-chat-session-option-labels-text'
import { BotAgentLaunchPicker, type BotAgentSetup } from './BotAgentLaunchPicker'
import { useBotModelDisplay } from './bot-model-summary'

/** What answers, at the right of the manager's input box as in any chat: its model and effort, and
 *  behind them every engine this computer has. */
export function SquadManagerEnginePicker({
  engine,
  launch,
  folderWorkspaceId,
  menuModel,
  choices,
  disabled,
  onChange
}: {
  engine: BotAgent
  launch?: BotLaunch
  folderWorkspaceId?: string
  menuModel: NewTabAgentMenuModel
  choices: readonly BotAgent[]
  disabled: boolean
  onChange: (setup: BotAgentSetup) => void
}): React.JSX.Element {
  const display = useBotModelDisplay({
    agent: engine,
    hostId: LOCAL_EXECUTION_HOST_ID,
    folderWorkspaceId: folderWorkspaceId ?? '',
    ...(launch ? { launch } : {})
  })
  const effort = launch?.options?.effort ?? launch?.options?.reasoningEffort
  const effortLabel =
    effort && display.effortLabel
      ? nativeChatSessionChoiceShortLabel(
          { value: effort, label: display.effortLabel },
          say,
          'effort'
        )
      : undefined
  const fast =
    launch?.options?.fastMode === 'true' ||
    ['fast', 'priority'].includes(launch?.options?.serviceTier ?? '')
  return (
    <div className="max-w-[min(16rem,45cqi)] min-w-0" title={display.fullLabel}>
      <BotAgentLaunchPicker
        model={menuModel}
        choices={choices}
        value={{ agent: engine, ...(launch ? { launch } : {}) }}
        worktreeId={folderWorkspaceId ? folderWorkspaceKey(folderWorkspaceId) : undefined}
        withPermission={false}
        showChatDefaultHint={false}
        variant="switcher"
        quiet={{
          label: modelNameBesideIcon(display.modelLabel, display.engineLabel),
          detail: effortLabel,
          icon: (
            <>
              {fast ? <Zap aria-hidden className="size-3.5 fill-current" /> : null}
              <AgentVariantIcon agent={engine} size={14} />
            </>
          )
        }}
        inline
        align="end"
        disabled={disabled}
        onChange={onChange}
      />
    </div>
  )
}
