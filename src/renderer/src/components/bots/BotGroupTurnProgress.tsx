import { Check, TriangleAlert } from 'lucide-react'
import { LoadingSpinner } from '@/components/ui/LoadingSpinner'
import { Button } from '@/components/ui/button'
import { formatUiNarrowDurationFromSeconds } from '@/i18n/relative-time-format'
import { useTranslate } from '@/i18n/use-translate'
import { useNow } from '@/lib/window-activity/use-now'
import type { BotGroupTurnProgress as Progress } from '../../../../shared/bots/bot-group-turn-progress'
import { botGroupTurnProgressLines } from '../../../../shared/bots/bot-group-turn-progress-copy'

const seconds = (ms: number): string => formatUiNarrowDurationFromSeconds(Math.floor(ms / 1000))

/** What a running member has done and is doing, kept in its one bubble so the room is not flooded. */
export function BotGroupTurnProgress({
  progress,
  onOpenChat,
  onStop
}: {
  progress: Progress
  onOpenChat: () => void
  onStop: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const { done, now, stall } = botGroupTurnProgressLines(progress, useNow(1000), t)
  return (
    <div data-group-turn-progress className="space-y-1 text-xs text-chat-foreground-faint">
      {done.map(({ phase, text, ms }) => (
        <div key={phase} className="flex items-center gap-2">
          <Check className="size-3.5 shrink-0 text-status-success" />
          <span className="min-w-0 flex-1 truncate">{text}</span>
          <span className="shrink-0 tabular-nums">{seconds(ms)}</span>
        </div>
      ))}
      <div className="flex items-center gap-2">
        <LoadingSpinner className="size-3.5 shrink-0" />
        <span className="shrink-0 text-chat-foreground">{now.text}</span>
        <span className="min-w-0 flex-1 truncate" title={now.detail ?? undefined}>
          {now.detail}
        </span>
        {now.ms === null ? null : <span className="shrink-0 tabular-nums">{seconds(now.ms)}</span>}
      </div>
      {stall ? (
        <div role="status" className="flex flex-wrap items-center gap-2 pt-1">
          <TriangleAlert className="size-3.5 shrink-0 text-status-warning" />
          <span className="mr-auto text-status-warning-text">{stall}</span>
          <Button variant="outline" size="xs" onClick={onOpenChat}>
            {t('bots.groups.progress.openChat', 'See its steps')}
          </Button>
          <Button variant="outline" size="xs" onClick={onStop}>
            {t('bots.groups.progress.stop', 'Stop')}
          </Button>
        </div>
      ) : null}
    </div>
  )
}
