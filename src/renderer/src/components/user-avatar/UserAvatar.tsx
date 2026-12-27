import { UserRound } from 'lucide-react'
import { cn } from '@/lib/class-names'
import { useUserAvatarSrc } from './use-user-avatar-src'

/** This computer's user: their picture, else the default icon. Round, where a bot's tile is square. */
export function UserAvatar({ className }: { className?: string }): React.JSX.Element {
  const src = useUserAvatarSrc()
  return (
    <span
      aria-hidden
      data-user-avatar={src ? 'custom' : 'default'}
      className={cn(
        'flex size-6 shrink-0 items-center justify-center overflow-hidden rounded-full border border-border bg-muted text-muted-foreground',
        src && 'border-0 bg-transparent',
        className
      )}
    >
      {src ? (
        <img src={src} alt="" draggable={false} className="size-full object-cover" />
      ) : (
        <UserRound className="size-3/5" />
      )}
    </span>
  )
}
