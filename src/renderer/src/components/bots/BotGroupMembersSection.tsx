import { SlidersHorizontal } from 'lucide-react'
import { AgentIcon } from '@/components/agent/icons/AgentIcon'
import { useTranslate } from '@/i18n/use-translate'
import type { Bot } from '../../../../shared/bot-types'
import { BotAvatar } from './BotAvatar'
import { openBotModelSettings, useBotModelDisplay } from './bot-model-summary'
import { useBotGroupMemberLaunch } from './bot-group-member-models-store'
import { useBotAgentDisabled } from './use-bot-agent-choices'
import { useLowEngineQuota } from './use-low-engine-quota'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'

function BotGroupMemberCardRow({
  bot,
  groupId
}: {
  bot: Bot
  groupId?: string
}): React.JSX.Element {
  const t = useTranslate()
  const groupLaunch = useBotGroupMemberLaunch(groupId, bot.id)
  const effectiveLaunch = groupLaunch ?? bot.launch
  const model = useBotModelDisplay({ ...bot, launch: effectiveLaunch })
  const agentDisabled = useBotAgentDisabled(bot)
  const quota = useLowEngineQuota(bot.agent, effectiveLaunch?.model)
  // The usage read here is this computer's.
  const quotaLeft = bot.hostId === LOCAL_EXECUTION_HOST_ID ? quota : null
  const hint = t(
    'bots.groups.panel.openBotToChangeModel',
    'Click to open {{name}} and change model',
    {
      name: bot.name
    }
  )
  const summary = model.fullLabel ? `${bot.name} · ${model.fullLabel}` : bot.name
  const tooltip = `${summary} · ${hint}`

  return (
    <button
      type="button"
      onClick={() => openBotModelSettings(bot)}
      title={tooltip}
      aria-label={tooltip}
      className="group flex w-full cursor-pointer items-center gap-2 rounded-md px-1.5 py-1.5 text-left transition-colors hover:bg-accent/60 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
    >
      <BotAvatar bot={bot} className="size-7 shrink-0 rounded-full text-sm" />
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-1.5">
          <span className="truncate text-[13px] font-medium leading-4 text-foreground">
            {bot.name}
          </span>
          {bot.paused ? (
            <span className="shrink-0 rounded bg-muted px-1 py-0.5 text-2xs leading-none text-muted-foreground">
              {t('bots.groups.panel.paused', 'Paused')}
            </span>
          ) : null}
          {agentDisabled ? (
            <span className="shrink-0 rounded bg-status-warning-background px-1 py-0.5 text-2xs leading-none text-status-warning-text">
              {t('bots.groups.panel.agentDisabled', 'Not installed')}
            </span>
          ) : null}
        </span>
        {bot.agent ? (
          <span className="mt-0.5 flex items-center gap-1 text-xs leading-4 text-muted-foreground">
            <AgentIcon agent={bot.agent} size={12} className="shrink-0" />
            <span className="min-w-0 truncate">{model.compactLabel}</span>
            {quotaLeft !== null ? (
              <span className="shrink-0 text-status-warning-text">
                {t('bots.groups.panel.quotaLeft', '{{percent}}% quota left', {
                  percent: quotaLeft
                })}
              </span>
            ) : null}
          </span>
        ) : null}
      </span>
      <SlidersHorizontal
        className="size-3.5 shrink-0 text-muted-foreground/50 transition-colors group-hover:text-foreground"
        aria-hidden="true"
      />
    </button>
  )
}

export function BotGroupMembersSection({
  members,
  groupId
}: {
  members: readonly Bot[]
  groupId?: string
}): React.JSX.Element | null {
  const t = useTranslate()
  if (members.length === 0) {
    return null
  }
  const title = t('bots.groups.panel.members', 'Members')
  return (
    <section
      className="rounded-lg border border-border/60 bg-card/40 p-2"
      aria-label={t('bots.groups.panel.membersCount', 'Members {{count}}', {
        count: members.length
      })}
    >
      <div className="flex items-center justify-between px-1 pb-1.5">
        <span className="text-xs font-medium text-foreground">{title}</span>
        <span className="rounded-full bg-secondary px-2 py-0.5 font-mono text-[11px] leading-none text-muted-foreground">
          {members.length}
        </span>
      </div>
      <div className="flex flex-col gap-0.5">
        {members.map((bot) => (
          <BotGroupMemberCardRow key={bot.id} bot={bot} groupId={groupId} />
        ))}
      </div>
    </section>
  )
}
