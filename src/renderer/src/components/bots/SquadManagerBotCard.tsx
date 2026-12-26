import { useEffect, useMemo } from 'react'
import { diffLines } from 'diff'
import { ArrowRight, X } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/class-names'
import type { Bot } from '../../../../shared/bot-types'
import type { BotGroup } from '../../../../shared/bots/bot-group'
import type {
  SquadBotAction,
  SquadBotOperation,
  SquadBotUpdate
} from '../../../../shared/bots/squad-bot-action'
import type { BotHome } from '../settings/bots/bot-home-files'
import { useBotHome, useBotHomeFile } from '../settings/bots/use-bot-home-file'
import { BotAvatar } from './BotAvatar'
import { botAgentLabel } from './bot-presentation'
import { SquadBotDefinitionFields } from './SquadBotDefinitionFields'
import { SquadManagerCardShell } from './SquadManagerCardShell'
import { groupsOfBot } from './squad-manager-cards'
import type { useSquadManagerBotAction } from './use-squad-manager-bot-action'

type Card = ReturnType<typeof useSquadManagerBotAction>

function Change({
  label,
  from,
  to
}: {
  label: string
  from: string
  to: string
}): React.JSX.Element {
  return (
    <div className="flex min-w-0 items-center gap-2 text-xs">
      <span className="w-10 shrink-0 text-muted-foreground">{label}</span>
      <span className="truncate text-muted-foreground line-through">{from}</span>
      <ArrowRight className="size-3 shrink-0 text-muted-foreground" />
      <span className="truncate font-medium">{to}</span>
    </div>
  )
}

/** SOUL.md as it is against as it would be, a few unchanged lines around each change. */
function SoulDiff({
  home,
  soul,
  onRead
}: {
  home: BotHome
  soul: string
  onRead: (current: string) => void
}): React.JSX.Element {
  const { disk, readError } = useBotHomeFile(home, 'SOUL.md')
  useEffect(() => {
    if (disk !== null) {
      onRead(disk)
    }
  }, [disk, onRead])
  const parts = useMemo(
    () => (disk === null ? [] : diffLines(`${disk.trim()}\n`, `${soul.trim()}\n`)),
    [disk, soul]
  )
  if (disk === null) {
    return (
      <p className={cn('text-xs', readError ? 'text-destructive' : 'text-muted-foreground')}>
        {readError ? '没有读到它现在的职责说明，暂时不能确认' : '正在读取现在的职责说明…'}
      </p>
    )
  }
  return (
    <div className="scrollbar-sleek max-h-72 overflow-y-auto rounded-md border border-border py-1 text-xs leading-5">
      {parts.map((part, index) => {
        const lines = part.value.replace(/\n$/, '').split('\n')
        const quiet = !part.added && !part.removed
        const shown = quiet && lines.length > 4 ? [lines[0], '…', lines.at(-1) ?? ''] : lines
        return (
          <div
            key={index}
            className={cn(
              'px-2.5 break-words whitespace-pre-wrap',
              quiet && 'text-muted-foreground',
              part.added && 'bg-status-success-background',
              part.removed && 'bg-destructive/10 line-through'
            )}
          >
            {shown.join('\n') || ' '}
          </div>
        )
      })}
    </div>
  )
}

function UpdateDetails({
  bot,
  update,
  onSoulRead
}: {
  bot: Bot
  update: SquadBotUpdate
  onSoulRead: (botId: string, soul: string) => void
}): React.JSX.Element {
  const home = useBotHome(update.soul === undefined ? null : bot)
  const onRead = useMemo(
    () => (current: string) => onSoulRead(bot.id, current),
    [bot.id, onSoulRead]
  )
  const model = (value: string | null | undefined): string => value ?? '引擎默认'
  const engineChanged = update.agent !== undefined && update.agent !== bot.agent
  return (
    <div className="space-y-1.5">
      {update.name !== undefined ? <Change label="名称" from={bot.name} to={update.name} /> : null}
      {update.agent !== undefined ? (
        <Change label="引擎" from={botAgentLabel(bot.agent)} to={botAgentLabel(update.agent)} />
      ) : null}
      {(update.model !== undefined || engineChanged) &&
      model(bot.launch?.model) !== model(update.model) ? (
        <Change label="模型" from={model(bot.launch?.model)} to={model(update.model)} />
      ) : null}
      {update.addSkills?.length ? (
        <p className="text-xs">
          <span className="text-muted-foreground">增加技能　</span>
          {update.addSkills.join('、')}
        </p>
      ) : null}
      {update.removeSkills?.length ? (
        <p className="text-xs text-destructive">
          去掉技能　{update.removeSkills.join('、')}（会删掉技能文件）
        </p>
      ) : null}
      {update.soul !== undefined ? (
        <div className="space-y-1">
          <p className="text-xs text-muted-foreground">职责说明</p>
          {home ? <SoulDiff home={home} soul={update.soul} onRead={onRead} /> : null}
        </div>
      ) : null}
    </div>
  )
}

const ACTION_BADGES = {
  create: ['success', '新建'],
  update: ['warning', '修改'],
  delete: ['destructive', '删除']
} as const

function OperationRow({
  operation,
  bot,
  groups,
  error,
  disabled,
  onChange,
  onRemove,
  onSoulRead
}: {
  operation: SquadBotOperation
  bot: Bot | undefined
  groups: readonly BotGroup[]
  error: string | undefined
  disabled: boolean
  onChange: (operation: SquadBotOperation) => void
  onRemove: (() => void) | null
  onSoulRead: (botId: string, soul: string) => void
}): React.JSX.Element {
  const [variant, label] = ACTION_BADGES[operation.action]
  const affected = bot ? groupsOfBot(bot, groups).map((group) => group.name) : []
  const name = operation.action === 'create' ? operation.bot.name : (bot?.name ?? '未知 Bot')
  return (
    <div className="space-y-2.5 px-4 py-3">
      <div className="flex items-center gap-2.5">
        {bot ? <BotAvatar bot={bot} className="size-7 shrink-0 rounded-lg text-xs" /> : null}
        <span className="min-w-0 flex-1 truncate text-sm font-medium">{name}</span>
        <Badge variant={variant}>{label}</Badge>
        {onRemove ? (
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            disabled={disabled}
            aria-label={`不改 ${name}`}
            onClick={onRemove}
          >
            <X />
          </Button>
        ) : null}
      </div>
      {operation.action === 'create' ? (
        <SquadBotDefinitionFields
          bot={operation.bot}
          disabled={disabled}
          onChange={(next) => onChange({ ...operation, bot: next })}
        />
      ) : null}
      {operation.action === 'update' && bot ? (
        <UpdateDetails bot={bot} update={operation} onSoulRead={onSoulRead} />
      ) : null}
      {operation.action === 'delete' ? (
        <div className="space-y-1 text-xs">
          {affected.length > 0 ? (
            <p className="text-destructive">它会退出：{affected.join('、')}</p>
          ) : null}
          <p className="text-muted-foreground">它的文件夹会留在电脑上，包括职责说明和记忆。</p>
        </div>
      ) : operation.action === 'update' && affected.length > 0 ? (
        <p className="text-xs text-muted-foreground">会影响：{affected.join('、')}</p>
      ) : null}
      {error ? <p className="text-xs text-destructive">{error}</p> : null}
    </div>
  )
}

export function SquadManagerBotCard({
  action,
  bots,
  groups,
  card,
  sending
}: {
  action: SquadBotAction
  bots: readonly Bot[]
  groups: readonly BotGroup[]
  card: Card
  /** An answer is on its way, which may replace this card. */
  sending: boolean
}): React.JSX.Element {
  const { operations } = action
  const deletes = operations.some((operation) => operation.action === 'delete')
  const title = !deletes
    ? '确认改动'
    : operations.every((operation) => operation.action === 'delete')
      ? '确认删除'
      : '确认删除和改动'
  return (
    <SquadManagerCardShell
      header={<h2 className="text-sm font-semibold">{title}</h2>}
      summary={action.summary}
      error={card.applyError ?? card.errors.get('') ?? null}
      confirmLabel={card.applying ? '正在执行…' : deletes ? title : '确认'}
      destructive={deletes}
      applying={card.applying}
      blocked={sending || card.errors.size > 0 || card.waitingForSoul}
      onConfirm={() => void card.confirm()}
      onCancel={card.cancel}
    >
      {operations.map((operation, index) => (
        <OperationRow
          key={card.keys[index]}
          operation={operation}
          bot={
            operation.action === 'create'
              ? undefined
              : bots.find((bot) => bot.id === operation.botId)
          }
          groups={groups}
          error={card.errors.get(String(index))}
          disabled={card.applying}
          onChange={(next) => card.change(index, next)}
          onRemove={operations.length > 1 ? () => card.remove(index) : null}
          onSoulRead={card.soulRead}
        />
      ))}
    </SquadManagerCardShell>
  )
}
