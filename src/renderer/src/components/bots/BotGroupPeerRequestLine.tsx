import { useState } from 'react'
import { Check, CirclePause, CornerDownRight, Hand, Play } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { LoadingSpinner } from '@/components/ui/LoadingSpinner'
import { useTranslate } from '@/i18n/use-translate'
import { useUiLanguageRevision } from '@/i18n/use-ui-language-revision'
import type { BotGroupMessage } from '../../../../shared/bots/bot-group'
import {
  botGroupHoldLine,
  type BotGroupHoldLine
} from '../../../../shared/bots/bot-group-handoff-hold'
import { botGroupPeerLine } from '../../../../shared/bots/bot-group-peer-line'

const HOLD_CARD_CLASS =
  'mx-auto flex max-w-xl flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card px-3 py-2 text-xs text-foreground'

function HoldIcon({ state }: Pick<BotGroupHoldLine, 'state'>): React.JSX.Element {
  switch (state) {
    case 'judging':
      return <LoadingSpinner className="size-3.5" />
    case 'needs-you':
      return <Hand className="size-3.5 text-status-warning" />
    case 'redirected':
      return <CornerDownRight className="size-3.5" />
    case 'taken-over':
      return <CirclePause className="size-3.5" />
    case 'continued':
    case 'resumed':
      return <Check className="size-3.5" />
  }
}

/** A stopped chain: a card while its owner is asked, a quiet line otherwise. */
function BotGroupHoldRow({
  hold: { state, title, detail, guidance },
  resuming,
  onContinue
}: {
  hold: BotGroupHoldLine
  resuming: boolean
  onContinue: (() => void) | undefined
}): React.JSX.Element {
  const asks = state === 'needs-you'
  return (
    <div
      data-group-peer-request
      data-group-hold={state}
      className={
        asks
          ? HOLD_CARD_CLASS
          : 'mx-auto flex max-w-xl flex-wrap items-center justify-between gap-2 px-3 text-xs text-chat-foreground-faint'
      }
    >
      <div className="flex min-w-0 flex-1 gap-2">
        <span className="mt-0.5 shrink-0">
          <HoldIcon state={state} />
        </span>
        <div role="status" className="min-w-0 flex-1 space-y-0.5 break-words">
          <p className={asks ? 'font-medium' : 'text-chat-foreground'}>{title}</p>
          {guidance ? <p className="text-chat-foreground">{guidance}</p> : null}
          {detail ? <p className={asks ? 'text-muted-foreground' : undefined}>{detail}</p> : null}
        </div>
      </div>
      {onContinue ? (
        <Button
          type="button"
          variant={asks ? 'outline' : 'ghost'}
          size="sm"
          className="h-7 shrink-0 gap-1 px-2.5 text-xs"
          disabled={resuming}
          onClick={onContinue}
        >
          <Play className="size-3" />
          {resuming ? '处理中…' : '继续执行'}
        </Button>
      ) : null}
    </div>
  )
}

/** A bot-to-bot hand-off: who asked whom, or whose reply the asker read, between the owner's messages. */
export function BotGroupPeerRequestLine({
  message,
  onResumeCircuitBreaker
}: {
  message: BotGroupMessage
  onResumeCircuitBreaker?: (message: BotGroupMessage) => Promise<void> | void
}): React.JSX.Element {
  const t = useTranslate()
  useUiLanguageRevision()
  const [resuming, setResuming] = useState(false)
  const [released, setReleased] = useState(false)
  const resumed = released || message.pausedHandoff?.resumed === true
  const line = botGroupPeerLine(message)

  const hold = botGroupHoldLine(message, t)
  const resume = (): void => {
    if (onResumeCircuitBreaker) {
      setResuming(true)
      void Promise.resolve(onResumeCircuitBreaker(message))
        .then(() => setReleased(true))
        .finally(() => setResuming(false))
    }
  }

  if (message.backgroundCheckWake || message.finalCheckWake) {
    return (
      <p data-group-peer-request className="text-center text-xs text-chat-foreground-faint">
        {message.backgroundCheckWake
          ? t(
              'bots.groups.backgroundCheckWake',
              'Squad asked {{bot}} to read the background check result',
              { bot: message.turns[0]?.botName ?? '' }
            )
          : t('bots.groups.finalCheckWake', 'Squad asked {{bot}} to run the complete check', {
              bot: message.turns[0]?.botName ?? ''
            })}
      </p>
    )
  }

  if (hold) {
    return (
      <BotGroupHoldRow
        hold={hold}
        resuming={resuming}
        onContinue={hold.canContinue && !released && onResumeCircuitBreaker ? resume : undefined}
      />
    )
  }

  if (line.kind === 'paused') {
    const noticeText =
      message.text.trim() ||
      t('bots.groups.handoffsPaused', 'Paused after {{count}} hand-offs. Reply to continue.', line)
    return (
      <div data-group-peer-request data-circuit-breaker-paused className={HOLD_CARD_CLASS}>
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <CirclePause className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="leading-relaxed">{noticeText}</span>
        </div>
        {onResumeCircuitBreaker ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 shrink-0 gap-1 px-2.5 text-xs"
            disabled={resuming || resumed}
            onClick={resume}
          >
            {resumed ? (
              <>
                <Check className="size-3 text-status-success" />
                {message.pausedHandoff ? '已继续' : '已解除限制'}
              </>
            ) : (
              <>
                <Play className="size-3" />
                {resuming ? '处理中…' : message.pausedHandoff ? '继续执行' : '解除限制'}
              </>
            )}
          </Button>
        ) : null}
      </div>
    )
  }

  return (
    <p data-group-peer-request className="text-center text-xs text-chat-foreground-faint">
      {line.kind === 'asked'
        ? t('bots.groups.peerAsked', '{{from}} asked {{to}}', line)
        : line.kind === 'told'
          ? t('bots.groups.peerTold', '{{from}} told {{to}}', line)
          : line.kind === 'read'
            ? t('bots.groups.peerReplyRead', "{{reader}} read {{peer}}'s reply", line)
            : line.kind === 'items'
              ? t('bots.groups.peerReadItems', '{{bot}} read an update to its items', line)
              : t('bots.groups.peerFollowedUp', '{{bot}} followed up', line)}
    </p>
  )
}
