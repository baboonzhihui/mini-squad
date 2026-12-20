import { cn } from '@/lib/class-names'
import squadIconUrl from '../../../../../resources/icon.png?url'

/** Bundled Squad app icon matching the desktop executable and taskbar icon. */
export function SquadBrandCrest({
  size = 'sm',
  className
}: {
  size?: 'sm' | 'lg'
  className?: string
}): React.JSX.Element {
  const isLg = size === 'lg'
  return (
    <img
      src={squadIconUrl}
      alt=""
      aria-hidden="true"
      draggable={false}
      className={cn(
        'shrink-0 select-none object-contain',
        isLg ? 'size-16 rounded-2xl' : 'size-5 rounded-sm',
        className
      )}
    />
  )
}
