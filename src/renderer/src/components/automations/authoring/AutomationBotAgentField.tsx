// A bot automation's agent: the bot's, or its own agent and model for runs in a new conversation.
import { InstallAgentButton } from '@/components/settings/ai-providers/InstallAgentButton'
import { botHostTarget } from '@/lib/bot-hosts'
import { BotAgentLaunchPicker } from '@/components/bots/BotAgentLaunchPicker'
import { botAgentLabel } from '@/components/bots/bot-presentation'
import { useBotAgentMenu } from '@/components/bots/use-bot-agent-choices'
import { launchModelLabel } from '@/components/agent/agent-launch-model-label'
import { useTranslate } from '@/i18n/use-translate'
import type { AutomationBotTarget } from '../../../../../shared/automations/automation-definition'
import { modelNameBesideIcon } from '../../../../../shared/agent-session/options/model-name-beside-icon'
import type { Bot } from '../../../../../shared/bot-types'
import { botAutomationSetup } from '../../../../../shared/bots/bot-agent-setup'
import { isTuiAgentEnabled } from '../../../../../shared/agent-launch/catalog/tui-agent-selection'
import { folderWorkspaceKey } from '../../../../../shared/workspace/identity/workspace-scope'
import { AUTOMATION_EDITOR_SECTION_LABEL_CLASS, Field } from '../automation-page-parts'

/** "Opus 5.5": the model the bot's own setup runs, beside its agent's icon. */
function botSetupDetail(bot: Pick<Bot, 'agent' | 'launch'>): string {
  const agent = botAgentLabel(bot.agent)
  const model = launchModelLabel(bot.agent, bot.launch?.model)
  return model ? modelNameBesideIcon(model, agent) : agent
}

export function AutomationBotAgentField({
  target,
  bot,
  onChange
}: {
  target: AutomationBotTarget
  bot: Pick<Bot, 'name' | 'agent' | 'launch' | 'hostId' | 'folderWorkspaceId'>
  onChange: (target: AutomationBotTarget) => void
}): React.JSX.Element {
  const t = useTranslate()
  const setup = botAutomationSetup(target, bot)
  const menu = useBotAgentMenu(bot.hostId, true, setup.agent)
  // A run in a chat continues that chat, whichever agent it is on.
  const inChat = target.runsIn !== 'new'
  const botAgentDisabled = !isTuiAgentEnabled(bot.agent, menu.disabledAgents)
  const setupAgentDisabled = !inChat && !isTuiAgentEnabled(setup.agent, menu.disabledAgents)
  const disabledTag = t('bots.groups.panel.agentDisabled', 'Not installed')
  return (
    <Field
      labelClassName={AUTOMATION_EDITOR_SECTION_LABEL_CLASS}
      label={t('automations.botTarget.agent', 'Agent')}
    >
      <BotAgentLaunchPicker
        model={menu.model}
        choices={menu.choices}
        value={{ agent: setup.agent, ...(setup.launch ? { launch: setup.launch } : {}) }}
        worktreeId={folderWorkspaceKey(bot.folderWorkspaceId)}
        withPermission={false}
        disabled={inChat}
        agentDisabled={setupAgentDisabled}
        inherit={
          inChat
            ? {
                label: t('automations.botTarget.agentInChat', "This chat's agent"),
                chosen: true,
                onChoose: () => {}
              }
            : {
                label: t('automations.botTarget.agentSameAsBot', 'Same as {{name}}', {
                  name: bot.name
                }),
                detail: botAgentDisabled
                  ? `${botSetupDetail(bot)} · ${disabledTag}`
                  : botSetupDetail(bot),
                agent: bot.agent,
                chosen: !setup.own,
                onChoose: () => {
                  const { agentSetup: _dropped, ...rest } = target
                  onChange(rest)
                }
              }
        }
        onChange={({ agent, launch }) =>
          onChange({ ...target, agentSetup: { agent, ...(launch ? { launch } : {}) } })
        }
      />
      {setupAgentDisabled ? (
        <div
          role="status"
          className="flex flex-wrap items-center gap-2 text-xs text-status-warning-text"
        >
          {t(
            'automations.botTarget.agentDisabled',
            '{{agent}} isn’t installed. Install it, or switch to another engine.',
            { agent: botAgentLabel(setup.agent) }
          )}
          <InstallAgentButton agent={setup.agent} target={botHostTarget(bot.hostId)} />
        </div>
      ) : null}
      {inChat ? (
        <p className="text-xs text-muted-foreground">
          {t(
            'automations.botTarget.agentInChatHelp',
            "A run in a chat continues on that chat's agent."
          )}
        </p>
      ) : null}
    </Field>
  )
}
