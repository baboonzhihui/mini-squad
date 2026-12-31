import { useState } from 'react'
import { ArrowLeftRight, ChevronDown, Plus, Undo2, X } from 'lucide-react'
import { AgentIcon } from '@/components/agent/icons/AgentIcon'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/class-names'
import { useAppStore } from '@/store'
import { isTuiAgentEnabled } from '../../../../shared/agent-launch/catalog/tui-agent-selection'
import { modelNameBesideIcon } from '../../../../shared/agent-session/options/model-name-beside-icon'
import { mascotAvatar } from '../../../../shared/bot-avatar'
import type { Bot } from '../../../../shared/bot-types'
import type { BotGroup } from '../../../../shared/bots/bot-group'
import { BOT_GROUP_NAME_MAX_LENGTH } from '../../../../shared/bots/bot-group-pick'
import type { SquadProposal, SquadProposalMember } from '../../../../shared/bots/squad-proposal'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'
import { BotAvatar } from './BotAvatar'
import { BotGroupSourceLink } from './BotGroupSourceLink'
import { botAgentLabel } from './bot-presentation'
import { SquadBotDefinitionFields } from './SquadBotDefinitionFields'
import { SquadManagerCardShell } from './SquadManagerCardShell'
import { SquadManagerProjectSelect } from './SquadManagerProjectSelect'
import { SquadMemberEngineChange } from './SquadMemberEngineChange'
import { addExistingMember } from './squad-manager-cards'
import { useClaudeThirdPartyService } from './use-claude-third-party-service'
import { useLowEngineQuota } from './use-low-engine-quota'
import type { useSquadManagerProposal } from './use-squad-manager-proposal'

type NewMember = Extract<SquadProposalMember, { kind: 'new' }>

function BotMenuItems({
  bots,
  onPick
}: {
  bots: readonly Bot[]
  onPick: (botId: string) => void
}): React.JSX.Element[] {
  return bots.map((bot) => (
    <DropdownMenuItem key={bot.id} onSelect={() => onPick(bot.id)}>
      <BotAvatar bot={bot} className="size-5 rounded text-2xs" />
      {bot.name}
    </DropdownMenuItem>
  ))
}

function MemberRow({
  member,
  bots,
  groups,
  addable,
  error,
  disabled,
  onChange,
  onRemove
}: {
  member: SquadProposalMember
  bots: readonly Bot[]
  groups: readonly BotGroup[]
  /** Bots that can take a new one's place. */
  addable: readonly Bot[]
  error: string | undefined
  disabled: boolean
  onChange: (member: SquadProposalMember) => void
  onRemove: () => void
}): React.JSX.Element {
  const [open, setOpen] = useState(false)
  /** The new bot this row was before the owner picked one they have, with their edits. */
  const [replaced, setReplaced] = useState<NewMember | null>(null)
  const existing =
    member.kind === 'existing' ? bots.find((bot) => bot.id === member.botId) : undefined
  const shown =
    member.kind === 'new'
      ? ({
          id: member.key,
          hostId: LOCAL_EXECUTION_HOST_ID,
          name: member.bot.name,
          avatar: member.bot.mascot ? mascotAvatar(member.bot.mascot) : null
        } as const)
      : existing
  const moves =
    member.kind === 'existing' && (member.agent !== undefined || member.model !== undefined)
  const agent = member.kind === 'new' ? member.bot.agent : (member.agent ?? existing?.agent)
  const model =
    member.kind === 'new'
      ? member.bot.model
      : moves
        ? (member.model ?? undefined)
        : existing?.launch?.model
  const service = useClaudeThirdPartyService(LOCAL_EXECUTION_HOST_ID, agent === 'claude')
  const disabledTuiAgents = useAppStore((state) => state.settings?.disabledTuiAgents)
  const agentDisabled = Boolean(agent && !isTuiAgentEnabled(agent, disabledTuiAgents))
  const shownModel = model ?? service?.model
  const quota = useLowEngineQuota(agent, model)
  return (
    <div className="px-4 py-2.5">
      <div className="flex items-center gap-2.5">
        {shown ? <BotAvatar bot={shown} className="size-7 shrink-0 rounded-lg text-xs" /> : null}
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-2">
            <span className="truncate text-sm font-medium">{shown?.name ?? '未知 Bot'}</span>
            {agent ? (
              <span
                className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground"
                title={[botAgentLabel(agent), shownModel].filter(Boolean).join(' · ')}
              >
                <AgentIcon agent={agent} size={12} className="shrink-0" />
                <span className="sr-only">{botAgentLabel(agent)}</span>
                <span className="truncate">
                  {shownModel ? modelNameBesideIcon(shownModel, botAgentLabel(agent)) : '默认模型'}
                </span>
              </span>
            ) : null}
            {agentDisabled ? (
              <span className="shrink-0 rounded bg-status-warning-background px-1 py-0.5 text-2xs leading-none text-status-warning-text">
                已停用
              </span>
            ) : null}
          </div>
          {service ? (
            <p className="text-xs text-status-warning-text">
              Claude Code 现在走第三方服务（{service.host}），不用 Claude 订阅
            </p>
          ) : null}
          {agent && quota !== null && !service ? (
            <p className="text-xs text-status-warning-text">
              {botAgentLabel(agent)} 额度只剩 {quota}%，可能不够做完，可以先给它换个引擎
            </p>
          ) : null}
          {member.reason ? <p className="text-xs text-muted-foreground">{member.reason}</p> : null}
        </div>
        {(member.kind === 'new' ? addable.length > 0 : replaced) ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="ghost"
                size="xs"
                disabled={disabled}
                aria-label={`${member.kind === 'new' ? '改用已有的 Bot，不新建' : '重新选择'} ${shown?.name ?? ''}`}
              >
                <ArrowLeftRight />
                {member.kind === 'new' ? '改用已有' : '重选'}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {member.kind === 'existing' && replaced ? (
                <>
                  <DropdownMenuItem onSelect={() => onChange(replaced)}>
                    <Undo2 />
                    换回新建“{replaced.bot.name}”
                  </DropdownMenuItem>
                  {addable.length > 0 ? <DropdownMenuSeparator /> : null}
                </>
              ) : null}
              <BotMenuItems
                bots={addable}
                onPick={(botId) => {
                  if (member.kind === 'new') {
                    setReplaced(member)
                  }
                  // Its reason said why to make a new one.
                  onChange({ kind: 'existing', key: member.key, botId })
                }}
              />
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}
        <Badge variant={member.kind === 'new' ? 'warning' : 'success'}>
          {member.kind === 'new' ? '新建' : '已有'}
        </Badge>
        {member.kind === 'new' ? (
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-expanded={open}
            aria-label={`编辑 ${member.bot.name}`}
            onClick={() => setOpen(!open)}
          >
            <ChevronDown className={cn('transition-transform', open && 'rotate-180')} />
          </Button>
        ) : null}
        <Button
          type="button"
          variant="ghost"
          size="icon-xs"
          disabled={disabled}
          aria-label={`移除 ${shown?.name ?? '成员'}`}
          onClick={onRemove}
        >
          <X />
        </Button>
      </div>
      {moves && existing ? (
        <SquadMemberEngineChange
          bot={existing}
          groups={groups}
          disabled={disabled}
          onKeep={() => {
            const { agent: _agent, model: _model, modelIssue: _issue, ...kept } = member
            onChange(kept)
          }}
        />
      ) : null}
      {error ? <p className="mt-1.5 text-xs text-destructive">{error}</p> : null}
      {open && member.kind === 'new' ? (
        <div className="mt-2.5">
          <SquadBotDefinitionFields
            bot={member.bot}
            disabled={disabled}
            onChange={(bot) => onChange({ ...member, bot })}
          />
        </div>
      ) : null}
    </div>
  )
}

export function SquadManagerProposalCard({
  proposal,
  bots,
  groups,
  card,
  sending
}: {
  proposal: SquadProposal
  bots: readonly Bot[]
  groups: readonly BotGroup[]
  card: ReturnType<typeof useSquadManagerProposal>
  /** An answer is on its way, which may replace this card. */
  sending: boolean
}): React.JSX.Element {
  const { errors, joinable, applying, change } = card
  const used = new Set(
    proposal.members.flatMap((member) => (member.kind === 'existing' ? [member.botId] : []))
  )
  const addable = joinable.filter((bot) => !used.has(bot.id))
  return (
    <SquadManagerCardShell
      header={
        <>
          <h2 className="text-sm font-semibold">新建群组</h2>
          <div className="grid gap-2 sm:grid-cols-2">
            <Input
              aria-label="群组名称"
              placeholder="群组名称"
              value={proposal.groupName}
              maxLength={BOT_GROUP_NAME_MAX_LENGTH}
              disabled={applying}
              onChange={(event) =>
                change((current) => ({ ...current, groupName: event.target.value }))
              }
            />
            <SquadManagerProjectSelect
              value={proposal.projectId}
              disabled={applying}
              onChange={(projectId) => change((current) => ({ ...current, projectId }))}
            />
          </div>
          <BotGroupSourceLink url={proposal.sourceUrl} />
        </>
      }
      summary={proposal.summary}
      error={card.applyError ?? errors.get('') ?? null}
      confirmLabel={applying ? '正在建群…' : '确认建群'}
      applying={applying}
      blocked={sending || errors.size > 0}
      onConfirm={() => void card.confirm()}
      onCancel={card.cancel}
    >
      {proposal.members.map((member) => (
        <MemberRow
          key={member.key}
          member={member}
          bots={bots}
          groups={groups}
          addable={addable}
          error={errors.get(member.key)}
          disabled={applying}
          onChange={(next) =>
            change((current) => ({
              ...current,
              members: current.members.map((entry) => (entry.key === next.key ? next : entry))
            }))
          }
          onRemove={() =>
            change((current) => ({
              ...current,
              members: current.members.filter((entry) => entry.key !== member.key)
            }))
          }
        />
      ))}
      <div className="px-3 py-1.5">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="xs"
              disabled={applying || addable.length === 0}
            >
              <Plus />
              添加已有的 Bot
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start">
            <BotMenuItems
              bots={addable}
              onPick={(botId) => change((current) => addExistingMember(current, botId))}
            />
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </SquadManagerCardShell>
  )
}
