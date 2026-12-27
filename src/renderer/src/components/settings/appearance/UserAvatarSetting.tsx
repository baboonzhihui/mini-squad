import { useRef, useState } from 'react'
import { CircleAlert, ImageUp } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { UserAvatar } from '@/components/user-avatar/UserAvatar'
import { BOT_AVATAR_ACCEPT } from '@/components/bots/bot-avatar-intake'
import { useIntakeErrorMessage } from '@/components/bots/BotPictureIntakeLine'
import {
  useBotAvatarIntakeHost,
  useBotAvatarIntakeState
} from '@/components/bots/use-bot-avatar-intake'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import type { UserAvatarSaveResult } from '../../../../../shared/user-avatar'
import { SettingsRow } from '../form-controls/SettingsFormControls'

async function changeLanded(write: () => Promise<UserAvatarSaveResult | void>): Promise<boolean> {
  try {
    const result = await write()
    return !result || result.ok
  } catch (error) {
    console.warn('[user-avatar] change failed:', error)
    return false
  }
}

/** The user's picture: crops as a bot's does, and main stores it, which updates every open room. */
export function UserAvatarSetting(): React.JSX.Element {
  const t = useTranslate()
  const errorMessage = useIntakeErrorMessage()
  const rootRef = useRef<HTMLDivElement>(null)
  const fileRef = useRef<HTMLInputElement>(null)
  const [saving, setSaving] = useState(false)
  const custom = useAppStore((state) => Boolean(state.settings?.userAvatar))

  const change = async (write: () => Promise<UserAvatarSaveResult | void>): Promise<void> => {
    setSaving(true)
    const saved = await changeLanded(write)
    setSaving(false)
    if (!saved) {
      toast.error(
        t('settings.appearance.userAvatar.saveFailed', "Couldn't save your picture. Try again.")
      )
    }
  }
  const intake = useBotAvatarIntakeState({
    onPicture: (png) => void change(() => window.api.userAvatar.save(png)),
    undoable: false
  })
  useBotAvatarIntakeHost(rootRef, intake)
  const busy = saving || intake.reading
  const { line } = intake

  return (
    <div ref={rootRef}>
      <SettingsRow
        setting="userAvatar"
        label={t('settings.appearance.userAvatar.title', 'Your picture')}
        description={
          line.kind === 'error' ? (
            <span role="alert" className="inline-flex items-center gap-1.5 text-destructive">
              <CircleAlert className="size-3.5 shrink-0" />
              {errorMessage(line.error)}
            </span>
          ) : (
            t(
              'settings.appearance.userAvatar.description',
              'Shown beside your messages in group chats, here and on your phone.'
            )
          )
        }
        control={
          <div className="flex items-center gap-2">
            {custom ? (
              <Button
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={() => {
                  intake.dismiss()
                  void change(() => window.api.userAvatar.remove())
                }}
              >
                {t('settings.appearance.userAvatar.reset', 'Use default')}
              </Button>
            ) : null}
            <Button
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={() => fileRef.current?.click()}
            >
              <ImageUp />
              {custom
                ? t('settings.appearance.userAvatar.change', 'Change…')
                : t('settings.appearance.userAvatar.upload', 'Upload…')}
            </Button>
            <UserAvatar className="size-12" />
          </div>
        }
      />
      <input
        ref={fileRef}
        type="file"
        accept={BOT_AVATAR_ACCEPT}
        hidden
        data-user-avatar-input
        onChange={(event) => {
          const file = event.target.files?.[0]
          // Cleared so the same file can be picked again.
          event.target.value = ''
          if (file) {
            intake.take(file)
          }
        }}
      />
    </div>
  )
}
