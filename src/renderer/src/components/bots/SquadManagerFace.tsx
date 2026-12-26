import { Users } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { cn } from '@/lib/class-names'
import { SQUAD_MANAGER_TITLE } from '../../../../shared/bots/squad-manager'
import { CarriedBotAvatar } from './BotAvatar'
import { useSquadManagerProfile } from './squad-manager-profile-store'

/** The picture its owner picked for the manager, else its own icon. */
export function SquadManagerFace({ className }: { className: string }): React.JSX.Element {
  const { name, avatar } = useSquadManagerProfile()
  return avatar ? (
    <CarriedBotAvatar name={name} avatar={avatar} className={cn('shrink-0', className)} />
  ) : (
    <span
      aria-hidden
      className={cn(
        'flex shrink-0 items-center justify-center bg-primary/15 text-primary [&>svg]:size-1/2',
        className
      )}
    >
      <Users />
    </span>
  )
}

/** What it is, once its owner gave it a name of its own. */
export function SquadManagerTitleTag(): React.JSX.Element | null {
  const { name } = useSquadManagerProfile()
  return name === SQUAD_MANAGER_TITLE ? null : (
    <Badge variant="compactMuted">{SQUAD_MANAGER_TITLE}</Badge>
  )
}
