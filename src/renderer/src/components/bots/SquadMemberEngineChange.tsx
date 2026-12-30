import { Undo2 } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { modelNameBesideIcon } from '../../../../shared/agent-session/options/model-name-beside-icon'
import type { Bot } from '../../../../shared/bot-types'
import type { BotGroup } from '../../../../shared/bots/bot-group'
import { botAgentLabel } from './bot-presentation'
import { groupsOfBot } from './squad-manager-cards'

/** Under a member the card also moves to another engine or model: what it runs on now, and where else
 *  the change shows. */
export function SquadMemberEngineChange({
  bot,
  groups,
  disabled,
  onKeep
}: {
  bot: Bot
  groups: readonly BotGroup[]
  disabled: boolean
  onKeep: () => void
}): React.JSX.Element {
  const label = botAgentLabel(bot.agent)
  const model = bot.launch?.model
  const others = groupsOfBot(bot, groups).map((group) => group.name)
  return (
    <div className="mt-1 flex items-start gap-2 pl-9.5 text-xs">
      <p className="min-w-0 flex-1 text-status-warning-text">
        会换掉现在的 {label} · {model ? modelNameBesideIcon(model, label) : '默认模型'}
        {others.length > 0 ? `，这些群里也跟着换：${others.join('、')}` : ''}
      </p>
      <Button
        type="button"
        variant="ghost"
        size="xs"
        disabled={disabled}
        aria-label={`${bot.name} 不换引擎和模型`}
        onClick={onKeep}
      >
        <Undo2 />
        不换
      </Button>
    </div>
  )
}
