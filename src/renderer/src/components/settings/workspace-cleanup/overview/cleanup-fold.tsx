import type React from 'react'
import { useId, useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { cn } from '@/lib/class-names'
import { Collapse } from '@/components/ui/collapse'
import { useSettingsTargetReveal } from '../../section-layout/settings-target-highlight'

/** A folded part of the page that holds whole setting groups. */
export function CleanupFold({
  title,
  description,
  forceOpen,
  children
}: {
  title: string
  description: string
  /** A search found something in it. */
  forceOpen: boolean
  children: React.ReactNode
}): React.JSX.Element {
  const [ownOpen, setOwnOpen] = useState(false)
  const contentId = useId()
  const open = ownOpen || forceOpen
  const revealRef = useSettingsTargetReveal<HTMLElement>(() => setOwnOpen(true))
  return (
    <section ref={revealRef} className="space-y-3">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={contentId}
        disabled={forceOpen}
        onClick={() => setOwnOpen(!ownOpen)}
        className="flex w-full items-start gap-1.5 rounded-md px-1 py-1 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/50 disabled:cursor-default"
      >
        <ChevronRight
          aria-hidden="true"
          className={cn(
            'mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none',
            open && 'rotate-90'
          )}
        />
        <span className="min-w-0 space-y-1">
          <span
            data-settings-group-heading=""
            className="block text-base font-semibold leading-tight"
          >
            {title}
          </span>
          <span className="block text-xs text-muted-foreground">{description}</span>
        </span>
      </button>
      {/* Stays mounted while folded so a settings jump can find its rows. */}
      <Collapse id={contentId} open={open} keepMounted>
        <div className="space-y-6">{children}</div>
      </Collapse>
    </section>
  )
}
