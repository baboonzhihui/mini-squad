import { AgentIcon } from '@/components/agent/icons/AgentIcon'
import { botAgentLabel } from '@/components/bots/bot-presentation'
import { useTranslate } from '@/i18n/use-translate'
import { modelNameBesideIcon } from '../../../../../shared/agent-session/options/model-name-beside-icon'
import { isBotAgent } from '../../../../../shared/bot-types'

const NO_MODELS: readonly (string | null)[] = []

/** What ran: its engine's icon with the model, or how many; with the engine's name without models. */
export function MemberModels({
  agent,
  models = NO_MODELS
}: {
  agent: string | undefined
  models?: readonly (string | null)[]
}): React.JSX.Element | null {
  const t = useTranslate()
  if (!agent || !isBotAgent(agent)) {
    return null
  }
  const label = botAgentLabel(agent)
  const names = models.filter((model) => model !== null)
  return (
    <span className="flex min-w-0 items-center gap-1" title={[label, ...names].join(' · ')}>
      <AgentIcon agent={agent} size={12} className="shrink-0" />
      <span className={models.length > 0 ? 'sr-only' : 'truncate'}>{label}</span>
      {names[0] ? <span className="truncate">{modelNameBesideIcon(names[0], label)}</span> : null}
      {names.length > 1 ? (
        <span className="shrink-0">
          {t('stats.groupUsage.moreModels', '+{{more}}', { more: names.length - 1 })}
        </span>
      ) : null}
    </span>
  )
}
