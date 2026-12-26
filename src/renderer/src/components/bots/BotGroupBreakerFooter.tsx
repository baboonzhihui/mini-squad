import { useEffect, useRef, useState } from 'react'
import { useKeepFloatingTerminalTriggerClear } from '@/components/floating-terminal/trigger/floating-terminal-trigger-keep-clear'
import { callBotRpc } from '@/lib/bot-hosts'
import { installWindowVisibilityInterval } from '@/lib/window-activity/window-visibility-interval'
import type { BotGroup } from '../../../../shared/bots/bot-group'

export function BotGroupBreakerFooter({
  group,
  memberCount,
  working
}: {
  group: BotGroup
  memberCount: number
  working: number
}): React.JSX.Element {
  const [breakerStatus, setBreakerStatus] = useState<{
    maxHops: number
    hopCount: number
    tripped: boolean
  }>({ maxHops: 12, hopCount: 0, tripped: false })

  const footer = useRef<HTMLDivElement>(null)
  useKeepFloatingTerminalTriggerClear(footer)

  useEffect(() => {
    let cancelled = false
    const loadBreakerStatus = (): void => {
      void callBotRpc<{ maxHops: number; hopCount: number; tripped: boolean }>(
        group,
        'squad.handoff.status',
        { groupId: group.id }
      )
        .then((res) => {
          if (!cancelled && res && typeof res.hopCount === 'number') {
            setBreakerStatus(res)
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

  const hopPct = Math.min(
    100,
    Math.round((breakerStatus.hopCount / Math.max(1, breakerStatus.maxHops)) * 100)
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
          <span className="text-muted-foreground">交接熔断</span>
          <span
            className={
              breakerStatus.tripped
                ? 'font-mono font-medium text-destructive'
                : 'font-mono font-medium text-primary'
            }
          >
            {breakerStatus.hopCount} / {breakerStatus.maxHops} 跳
          </span>
        </div>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-secondary">
          <div
            className={`h-full rounded-full transition-all duration-300 ${
              breakerStatus.tripped ? 'bg-destructive' : 'bg-primary'
            }`}
            style={{ width: `${hopPct}%` }}
          />
        </div>
      </div>
    </div>
  )
}
