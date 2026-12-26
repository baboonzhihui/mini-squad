// The manager's picture and name at the top of its page, each changed where it shows.
import { useState } from 'react'
import { Pencil } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { cn } from '@/lib/class-names'
import { mascotAvatar, PICKABLE_BOT_MASCOT_IDS } from '../../../../shared/bot-avatar'
import type { SquadManagerProfile } from '../../../../shared/bots/squad-manager'
import { BOT_EDIT_HINT } from './bot-edit-hint'
import { BotNameInlineEdit } from './BotNameInlineEdit'
import { CarriedBotAvatar } from './BotAvatar'
import { SquadManagerFace, SquadManagerTitleTag } from './SquadManagerFace'
import { botErrorMessage } from './bot-presentation'
import { updateSquadManagerProfile, useSquadManagerProfile } from './squad-manager-profile-store'

async function save(changes: Partial<SquadManagerProfile>): Promise<void> {
  try {
    await updateSquadManagerProfile(changes)
  } catch (error) {
    toast.error(botErrorMessage(error))
  }
}

export function SquadManagerIdentity(): React.JSX.Element {
  const profile = useSquadManagerProfile()
  const [picking, setPicking] = useState(false)
  const pick = (avatar: string | null): void => {
    setPicking(false)
    if (avatar !== profile.avatar) {
      void save({ avatar })
    }
  }
  return (
    <>
      <Popover open={picking} onOpenChange={setPicking}>
        <PopoverTrigger asChild>
          <button
            type="button"
            aria-label="换头像"
            className="group/edit relative shrink-0 cursor-pointer rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            <SquadManagerFace className="size-8 rounded-lg" />
            <span
              aria-hidden
              className={cn(
                'pointer-events-none absolute inset-0 flex items-center justify-center rounded-[inherit] bg-black/55 text-white',
                BOT_EDIT_HINT
              )}
            >
              <Pencil className="size-3.5" />
            </span>
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" className="w-72">
          <div className="p-3">
            <div className="grid grid-cols-6 gap-2">
              {PICKABLE_BOT_MASCOT_IDS.map((id, index) => {
                const avatar = mascotAvatar(id)
                return (
                  <button
                    key={id}
                    type="button"
                    aria-label={`头像 ${index + 1}`}
                    aria-pressed={avatar === profile.avatar}
                    onClick={() => pick(avatar)}
                    className="cursor-pointer rounded-lg outline-none hover:ring-2 hover:ring-border focus-visible:ring-2 focus-visible:ring-ring aria-pressed:ring-2 aria-pressed:ring-primary"
                  >
                    <CarriedBotAvatar name="" avatar={avatar} className="size-9 rounded-lg" />
                  </button>
                )
              })}
            </div>
            {profile.avatar ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="mt-2 w-full"
                onClick={() => pick(null)}
              >
                恢复默认图标
              </Button>
            ) : null}
          </div>
        </PopoverContent>
      </Popover>
      <div className="min-w-0 flex-1">
        <h1 className="flex min-w-0 items-center gap-2">
          <BotNameInlineEdit
            bot={profile}
            update={({ name }) => save({ name })}
            className="text-sm font-semibold"
          />
          <SquadManagerTitleTag />
        </h1>
        <p className="truncate text-xs text-muted-foreground">
          维护 Bot，按需求建群，查看各群组进展
        </p>
      </div>
    </>
  )
}
