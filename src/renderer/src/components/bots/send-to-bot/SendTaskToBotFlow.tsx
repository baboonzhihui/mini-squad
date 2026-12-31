// Send to bot…: pick a bot for a GitHub task and, optionally, say what it should do. It starts a new
// chat with that bot; no workspace is made and GitHub is left alone.
import { CircleDot, GitPullRequest } from 'lucide-react'
import React, { useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { RadioGroup, RadioGroupItemSlot } from '@/components/ui/radio-group'
import { useTranslate } from '@/i18n/use-translate'
import { useBots } from '@/lib/bot-catalog'
import { useBotHostDown } from '@/lib/bot-host-views'
import { botRefKey } from '@/lib/bot-hosts'
import { isScreenSubmitShortcut } from '@/lib/keyboard/screen-submit-shortcut'
import type { Bot } from '../../../../../shared/bot-types'
import { sortBotsBySidebarOrder } from '../../../../../shared/bots/bot-homes'
import { BOT_TAKE_OVER_GOAL_MAX } from '../../../../../shared/bots/bot-take-over'
import { BotAvatar } from '../BotAvatar'
import { BotCreateButton } from '../BotCreateButton'
import { BotPickFilter, BotPickRow, BotPickRows, FILTER_FROM, filterByName } from '../BotPickList'
import { useBotAgentDisabled } from '../use-bot-agent-choices'
import { useBotHostLabel } from '../use-bot-host-label'
import { useBotPurposes } from '../use-bot-purposes'
import { sendTaskToBot } from './send-task-to-bot'
import { closeSendTaskToBot, type SendTaskToBotRequest } from './send-task-to-bot-open'

function BotOption({
  bot,
  purpose,
  on,
  popped
}: {
  bot: Bot
  purpose: string | null
  on: boolean
  popped: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const down = useBotHostDown(bot.hostId) !== null
  const agentDisabled = useBotAgentDisabled(bot)
  const host = useBotHostLabel(bot.hostId)
  const why = bot.paused
    ? t('bots.row.paused', 'Paused')
    : agentDisabled
      ? t('bots.sendTask.engineOff', 'Engine turned off')
      : down
        ? t('bots.sendTask.offline', 'Offline')
        : null
  const key = botRefKey(bot)
  return (
    <RadioGroupItemSlot value={key} disabled={why !== null}>
      <BotPickRow
        picture={<BotAvatar bot={bot} className="size-7 rounded-lg text-sm" />}
        name={bot.name}
        detail={[purpose, host].filter(Boolean).join(' · ') || null}
        on={on && why === null}
        pop={popped}
        trailing={
          why ? <span className="shrink-0 text-xs text-muted-foreground">{why}</span> : null
        }
      />
    </RadioGroupItemSlot>
  )
}

export function SendTaskToBotFlow({
  request: { task }
}: {
  request: SendTaskToBotRequest
}): React.JSX.Element {
  const t = useTranslate()
  const [note, setNote] = useState('')
  const [pickedKey, setPickedKey] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<string | null>(null)
  // A ref, since two submits can land before `busy` renders.
  const sending = useRef(false)
  const listed = useBots()
  const bots = useMemo(() => sortBotsBySidebarOrder([...listed]), [listed])
  const purposes = useBotPurposes()
  const shown = filterByName(bots, query, (bot) => bot.name)
  const picked = bots.find((bot) => botRefKey(bot) === pickedKey) ?? null
  const Icon = task.type === 'pr' ? GitPullRequest : CircleDot

  const submit = async (): Promise<void> => {
    if (!picked || sending.current) {
      return
    }
    sending.current = true
    setBusy(true)
    setFailure(null)
    setFailure(await sendTaskToBot(task, picked, note))
    setBusy(false)
    sending.current = false
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !busy && closeSendTaskToBot()}>
      <DialogContent className="max-w-md sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t('bots.sendTask.title', 'Send to a bot in a new chat')}</DialogTitle>
          <DialogDescription>
            <span className="flex min-w-0 items-start gap-2 text-left">
              <Icon className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <span className="min-w-0 break-words">
                <span className="text-foreground">{task.title}</span> #{task.number}
              </span>
            </span>
          </DialogDescription>
        </DialogHeader>
        <form
          className="space-y-4"
          onSubmit={(event) => {
            event.preventDefault()
            void submit()
          }}
          onKeyDown={(event) => {
            if (isScreenSubmitShortcut(event)) {
              event.preventDefault()
              event.currentTarget.requestSubmit()
            }
          }}
        >
          <div>
            {bots.length > FILTER_FROM ? <BotPickFilter value={query} onChange={setQuery} /> : null}
            <BotPickRows>
              <RadioGroup
                aria-label={t('bots.handToBot.pick', 'Bots')}
                value={pickedKey ?? ''}
                onValueChange={(next) => {
                  setPickedKey(next)
                  setFailure(null)
                }}
                layout="rows"
              >
                {shown.map((bot) => {
                  const key = botRefKey(bot)
                  return (
                    <BotOption
                      key={key}
                      bot={bot}
                      purpose={purposes.get(key) ?? null}
                      on={key === pickedKey}
                      popped={key === pickedKey}
                    />
                  )
                })}
              </RadioGroup>
            </BotPickRows>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="send-task-to-bot-note">
              {t('bots.sendTask.note', 'What should it do?')}
              <span className="font-normal text-muted-foreground">
                {t('bots.handToBot.optional', '(optional)')}
              </span>
            </Label>
            <Input
              id="send-task-to-bot-note"
              value={note}
              maxLength={BOT_TAKE_OVER_GOAL_MAX}
              autoComplete="off"
              onChange={(event) => setNote(event.target.value)}
            />
          </div>
          {failure ? (
            <p role="alert" className="text-xs leading-[18px] text-destructive">
              {failure}
            </p>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={closeSendTaskToBot}
            >
              {t('common.cancel', 'Cancel')}
            </Button>
            <BotCreateButton type="submit" busy={busy} disabled={!picked || busy}>
              {t('bots.sendTask.send', 'Send')}
            </BotCreateButton>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  )
}
