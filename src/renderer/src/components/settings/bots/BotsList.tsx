import { useMemo } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { BotAvatar } from '@/components/bots/BotAvatar'
import { botAgentLabel } from '@/components/bots/bot-presentation'
import { useBotAgentDisabled } from '@/components/bots/use-bot-agent-choices'
import { openBotSettingsPage } from '@/components/bots/bot-settings-open'
import {
  SettingsInsetGroup,
  SettingsInsetRow
} from '@/components/bots/settings-view/BotSettingsRows'
import { useTranslate } from '@/i18n/use-translate'
import { useBots } from '@/lib/bot-catalog'
import { selectExecutionHostDisplayLabel } from '@/runtime/hosts/display/execution-host-display-label'
import { useAppStore } from '@/store'
import type { Bot } from '../../../../../shared/bot-types'

function BotListRow({ bot }: { bot: Bot }): React.JSX.Element {
  const t = useTranslate()
  const agentDisabled = useBotAgentDisabled(bot)
  return (
    <SettingsInsetRow
      icon={<BotAvatar bot={bot} className="size-6 rounded-md text-xs" />}
      title={bot.name}
      detail={[
        agentDisabled
          ? `${botAgentLabel(bot.agent)} (${t('bots.groups.panel.agentDisabled', 'Not installed')})`
          : botAgentLabel(bot.agent),
        bot.paused
          ? t('bots.settingsPage.paused', 'Paused')
          : t('bots.settingsPage.active', 'Active')
      ].join(' · ')}
      onOpen={() => openBotSettingsPage(bot.id)}
    />
  )
}

/** Every bot, each opening its settings; grouped by computer once more than one has bots. */
export function BotsList(): React.JSX.Element {
  const t = useTranslate()
  const bots = useBots()
  const botGroups = useMemo(() => {
    const byHost = new Map<Bot['hostId'], Bot[]>()
    for (const bot of bots) {
      byHost.set(bot.hostId, [...(byHost.get(bot.hostId) ?? []), bot])
    }
    return [...byHost]
  }, [bots])
  const groupNames = useAppStore(
    useShallow((state) =>
      botGroups.map(([hostId]) => selectExecutionHostDisplayLabel(state, hostId, { t }))
    )
  )
  return (
    <>
      {botGroups.map(([hostId, groupBots], index) => (
        <SettingsInsetGroup
          key={hostId}
          title={botGroups.length > 1 ? groupNames[index] : undefined}
        >
          {groupBots.map((bot) => (
            <BotListRow key={bot.id} bot={bot} />
          ))}
        </SettingsInsetGroup>
      ))}
    </>
  )
}
