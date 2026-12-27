import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { openBotGroup } from '@/lib/bot-group-catalog'
import type { BotGroup } from '../../../../shared/bots/bot-group'
import { botErrorMessage } from './bot-presentation'

/** In place of the composer: threads are gone, and what one holds is only read. */
export function BotGroupOldThreadNote({ group }: { group: BotGroup }): React.JSX.Element {
  const t = useTranslate()
  return (
    <div
      role="status"
      className="mx-auto mb-4 flex w-fit max-w-full items-center gap-3 rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground"
    >
      <span className="min-w-0">
        {t(
          'bots.groups.oldThreadNote',
          'This is an old thread, kept to read. Continue in the group chat.'
        )}
      </span>
      <Button
        variant="outline"
        size="xs"
        className="shrink-0"
        onClick={() =>
          void openBotGroup(group).catch((error: unknown) => toast.error(botErrorMessage(error)))
        }
      >
        {t('bots.projectGroups.openRoom', 'Open group chat')}
      </Button>
    </div>
  )
}
