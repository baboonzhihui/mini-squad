import type React from 'react'
import { useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { cn } from '@/lib/class-names'
import { Button } from '@/components/ui/button'
import { Collapse } from '@/components/ui/collapse'
import { LoadingSpinner } from '@/components/ui/LoadingSpinner'

/** One thing on the page: what it is, why it is here, and what can be done with it. */
export function CleanupRow({
  name,
  kind,
  reason,
  path,
  busy = false,
  actions,
  details
}: {
  name: string
  /** What it is or whose, muted beside its name. */
  kind?: string
  reason: string
  path?: string
  /** Git is at work on it, which can take a while. */
  busy?: boolean
  actions?: React.ReactNode
  /** Opened by the row's own chevron. */
  details?: { label: string; content: React.ReactNode }
}): React.JSX.Element {
  const [open, setOpen] = useState(false)
  return (
    <div data-settings-row="" data-testid="cleanup-row" className="py-2.5">
      {/* The text keeps a minimum width, so a narrow pane wraps the buttons under it. */}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5">
        <div className="min-w-[min(15rem,100%)] flex-1 space-y-0.5">
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
            <span className="min-w-0 text-sm [overflow-wrap:anywhere]">{name}</span>
            {kind ? <span className="text-xs text-muted-foreground">{kind}</span> : null}
          </div>
          <p className="text-xs text-muted-foreground [overflow-wrap:anywhere]">{reason}</p>
          {path ? (
            <p className="truncate font-mono text-2xs text-muted-foreground" title={path}>
              {path}
            </p>
          ) : null}
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-1">
          {busy ? <LoadingSpinner className="mr-1 size-3.5 text-muted-foreground" /> : null}
          {details ? (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              aria-expanded={open}
              onClick={() => setOpen((value) => !value)}
            >
              <ChevronRight
                aria-hidden="true"
                className={cn(
                  'transition-transform motion-reduce:transition-none',
                  open && 'rotate-90'
                )}
              />
              {details.label}
            </Button>
          ) : null}
          {actions}
        </div>
      </div>
      {details ? (
        <Collapse open={open}>
          <div className="pt-2 pl-1">{details.content}</div>
        </Collapse>
      ) : null}
    </div>
  )
}

export function CleanupAction({
  label,
  name,
  tone = 'plain',
  disabled,
  onClick
}: {
  label: string
  /** What it acts on, for a reader that hears the button alone. */
  name: string
  tone?: 'plain' | 'main' | 'delete'
  disabled?: boolean
  onClick: () => void
}): React.JSX.Element {
  return (
    <Button
      type="button"
      size="xs"
      variant={
        tone === 'main' ? 'outline' : tone === 'delete' ? 'ghost-muted-destructive' : 'ghost'
      }
      disabled={disabled}
      aria-label={`${label} ${name}`}
      onClick={onClick}
    >
      {label}
    </Button>
  )
}
