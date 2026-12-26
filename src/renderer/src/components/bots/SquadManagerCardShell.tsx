import { LoadingSpinner } from '@/components/ui/LoadingSpinner'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/class-names'

/** The frame every manager card shares: what it does, its rows, and the owner's Confirm. */
export function SquadManagerCardShell({
  header,
  summary,
  error,
  hint,
  confirmLabel,
  destructive = false,
  applying,
  blocked,
  onConfirm,
  onCancel,
  children
}: {
  header: React.ReactNode
  summary?: string
  /** What went wrong on the last try, or what stops a try. */
  error: string | null
  hint?: string
  confirmLabel: string
  destructive?: boolean
  applying: boolean
  blocked: boolean
  onConfirm: () => void
  onCancel: () => void
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <section className="mx-auto max-w-3xl overflow-hidden rounded-xl border border-border bg-card shadow-xs">
      <div className="space-y-2 px-4 pt-3.5 pb-2.5">
        {header}
        {summary ? <p className="text-xs text-muted-foreground">{summary}</p> : null}
      </div>
      <div className="divide-y divide-border border-t border-border">{children}</div>
      {error ? (
        <p
          role="alert"
          className="border-t border-border px-4 py-2 text-xs break-words text-destructive"
        >
          {error}
        </p>
      ) : null}
      <div className="flex items-center justify-end gap-2 border-t border-border px-4 py-2.5">
        {hint ? (
          <span className="mr-auto min-w-0 text-xs text-muted-foreground">{hint}</span>
        ) : null}
        <Button type="button" variant="ghost" size="sm" disabled={applying} onClick={onCancel}>
          取消
        </Button>
        <Button
          type="button"
          size="sm"
          variant={destructive ? 'destructive' : 'default'}
          disabled={applying || blocked}
          onClick={onConfirm}
        >
          {applying ? <LoadingSpinner className={cn('size-3.5')} /> : null}
          {confirmLabel}
        </Button>
      </div>
    </section>
  )
}
