import { useTranslate } from '@/i18n/use-translate'
import type { RuntimeFileOperationArgs } from '@/runtime/files/runtime-file-client-types'
import type { NativeChatMessage } from '../../../../shared/native-chat/native-chat-types'
import { MessageRow } from '../native-chat/messages/rows/NativeChatMessageRow'
import { UserAvatar } from '../user-avatar/UserAvatar'

/** The owner's post under their name and picture, as a bot's turn sits under its own. */
export function BotGroupOwnerMessage({
  message,
  runtimeContext,
  onScrollMessageToTop
}: {
  message: NativeChatMessage
  runtimeContext: RuntimeFileOperationArgs | null
  onScrollMessageToTop: (element: HTMLElement) => void
}): React.JSX.Element {
  const t = useTranslate()
  const row = (
    <MessageRow
      message={message}
      expandSignal={false}
      structuredAttachments
      runtimeContext={runtimeContext}
      onScrollMessageToTop={onScrollMessageToTop}
    />
  )
  // An automation posted this one, so it draws as that run's own row.
  if (message.automationRun) {
    return row
  }
  return (
    <section data-group-owner-message={message.id} className="flex flex-col gap-1.5">
      <div className="flex items-center justify-end gap-2 py-0.5">
        <span className="text-xs font-medium text-chat-foreground">
          {t('bots.groups.you', 'You')}
        </span>
        <UserAvatar />
      </div>
      {row}
    </section>
  )
}
