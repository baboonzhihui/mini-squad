import React from 'react'
import { ArrowUpRight } from 'lucide-react'
import { Button } from '@/components/ui/button'

/** Jumps from a room turn to the member's own chat in this room. */
export function BotGroupDetailsButton({
  label,
  onOpen
}: {
  label: string
  onOpen: () => void
}): React.JSX.Element {
  return (
    <Button variant="ghost" size="icon-xs" title={label} aria-label={label} onClick={onOpen}>
      <ArrowUpRight className="size-3.5" />
    </Button>
  )
}
