import { useEffect, useRef, useState } from 'react'
import { useKeepFloatingTerminalTriggerClear } from '@/components/floating-terminal/trigger/floating-terminal-trigger-keep-clear'
import { useTranslate } from '@/i18n/use-translate'
import { callBotRpc } from '@/lib/bot-hosts'
import { installWindowVisibilityInterval } from '@/lib/window-activity/window-visibility-interval'
import type { BotGroup } from '../../../../shared/bots/bot-group'

/** `total` and `hold` are absent from an older host. */
type HandoffStatus = {
  maxHops: number
  hopCount: number
  total?: number
  hold?: 'judging' | 'waiting' | null
}

/** Who is in the group, and how far its hand-offs have gone by themselves. */
export function BotGroupBreakerFooter({
  group,
  memberCount,
  working
}: {
  group: BotGroup
  memberCount: number
  working: number
}): React.JSX.Element {
  const t = useTranslate()
  const [handoffs, setHandoffs] = useState<HandoffStatus>({ maxHops: 12, hopCount: 0 })

  const footer = useRef<HTMLDivElement>(null)
  useKeepFloatingTerminalTriggerClear(footer)

  useEffect(() => {
    let cancelled = false
    const loadBreakerStatus = (): void => {
      void callBotRpc<HandoffStatus>(group, 'squad.handoff.status', { groupId: group.id })
        .then((res) => {
          if (!cancelled && res && typeof res.hopCount === 'number') {
            setHandoffs(res)
          }
        })
        .catch(() => {})
    }
    loadBreakerStatus()
    const stop = installWindowVisibilityInterval({
      run: loadBreakerStatus,
      intervalMs: 3000,
      slowWhileUnfocused: true
    })
    return () => {
      cancelled = true
      stop()
    }
  }, [group])

  const progress = Math.min(
    100,
    Math.round((handoffs.hopCount / Math.max(1, handoffs.maxHops)) * 100)
  )

  return (
    <div
      ref={footer}
      className="shrink-0 space-y-2 border-t border-border bg-worktree-sidebar/60 px-3.5 py-3"
    >
      <div className="flex items-center justify-between text-[11px]">
        <span className="text-muted-foreground">本群小队</span>
        <span className="font-mono text-foreground">
          {memberCount} 名成员 · {working > 0 ? `${working} 运行中` : '待命'}
        </span>
      </div>
      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-[11px]">
          <span className="text-muted-foreground">
            {t('bots.groups.handoffProgress', 'Automatic hand-offs')}
          </span>
          <span className="font-mono text-foreground">
            {handoffs.hold === 'judging'
              ? t('bots.groups.handoffProgressJudging', 'Being checked')
              : handoffs.hold === 'waiting'
                ? t('bots.groups.handoffProgressWaiting', 'Waiting for you')
                : t('bots.groups.handoffProgressCount', '{{count}} so far', {
                    count: handoffs.total ?? handoffs.hopCount
                  })}
          </span>
        </div>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-secondary">
          <div
            className="h-full rounded-full bg-muted-foreground/60 transition-all duration-300 motion-reduce:transition-none"
            style={{ width: `${progress}%` }}
          />
        </div>
      </div>
    </div>
  )
}
