import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { useHostBots } from '@/lib/bot-catalog'
import { botHostTarget, botTarget } from '@/lib/bot-hosts'
import { readBotFailure } from '../../../../shared/bots/bot-failure-copy'
import type { BotGroupTurn } from '../../../../shared/bots/bot-group'
import type { ExecutionHostId } from '../../../../shared/execution-host/execution-host'
import { openAgentSettingsAction } from '../settings/navigation/open-agent-settings'
import { openBotModelSettings } from './bot-model-summary'

/** Why a member's turn did not run; quiet when its owner paused it. */
export function BotGroupTurnRejection({
  hostId,
  turn,
  words
}: {
  hostId: ExecutionHostId
  turn: BotGroupTurn
  words: string | null
}): React.JSX.Element {
  const t = useTranslate()
  const code = readBotFailure(turn.failure)?.code
  const agentDisabled = code === 'groupBotAgentDisabled'
  const bot = useHostBots(hostId, agentDisabled).find((entry) => entry.id === turn.botId)
  if (code === 'groupBotPaused') {
    return <p className="text-sm text-chat-foreground-faint [overflow-wrap:anywhere]">{words}</p>
  }
  return (
    <div role="alert" className="space-y-1.5">
      <p className="text-sm text-chat-warning [overflow-wrap:anywhere]">{words}</p>
      {agentDisabled ? (
        <div className="flex flex-wrap items-center gap-1.5">
          {bot ? (
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={() => openBotModelSettings(bot)}
            >
              {t('bots.groups.switchAgent', 'Switch engine')}
            </Button>
          ) : null}
          <Button
            type="button"
            variant="ghost"
            size="xs"
            onClick={() =>
              openAgentSettingsAction(bot ? botTarget(bot) : botHostTarget(hostId), t).onClick()
            }
          >
            {t('bots.groups.openEngineSettings', 'Enable in Settings')}
          </Button>
        </div>
      ) : null}
    </div>
  )
}
