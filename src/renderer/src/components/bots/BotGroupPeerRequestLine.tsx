import { useState } from 'react'
import { Check, Play, ShieldAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { useUiLanguageRevision } from '@/i18n/use-ui-language-revision'
import type { BotGroupMessage } from '../../../../shared/bots/bot-group'
import { botGroupPeerLine } from '../../../../shared/bots/bot-group-peer-line'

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

  if (line.kind === 'paused') {
    const noticeText =
      message.text.trim() ||
      t('bots.groups.handoffsPaused', 'Paused after {{count}} hand-offs. Reply to continue.', line)
    return (
      <div
        data-group-peer-request
        data-circuit-breaker-paused
        className="mx-auto flex max-w-xl flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-2 text-xs text-foreground"
      >
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <ShieldAlert className="size-3.5 shrink-0 text-amber-500" />
          <span className="leading-relaxed">{noticeText}</span>
        </div>
        {onResumeCircuitBreaker ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 shrink-0 gap-1 px-2.5 text-xs"
            disabled={resuming || resumed}
            onClick={() => {
              setResuming(true)
              void Promise.resolve(onResumeCircuitBreaker(message))
                .then(() => setReleased(true))
                .finally(() => setResuming(false))
            }}
          >
            {resumed ? (
              <>
                <Check className="size-3 text-emerald-500" />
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
