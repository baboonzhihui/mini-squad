import { useTranslate } from '@/i18n/use-translate'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/class-names'
import {
  useActiveBotGroupForRightSidebar,
  useBotForWorkspace
} from '@/components/bots/bot-workspace'
import { openBotItem } from '@/components/bots/items/bot-item-open'
import { botItemQuestionLine } from '../../../../../shared/bots/bot-item-ask'
import type { NativeChatBotAskedItem } from '../../../../../shared/native-chat/transcript/bot-chat/native-chat-bot-chat-rows'
import { useNativeChatVisualOwner } from '../media/visuals/native-chat-visual-owner'
import {
  botItemAskPartAnswered,
  botItemAskState
} from '../../../../../shared/bots/bot-item-ask-state'
import type { Bot } from '../../../../../shared/bots/bot-record-schemas'
import type { BotGroup } from '../../../../../shared/bots/bot-group'
import { useBotItemAskRead } from './bot-item-ask-reads'

export function NativeChatBotNeedsYouCards({
  items,
  ownerBotId
}: {
  items: readonly NativeChatBotAskedItem[]
  ownerBotId?: string
}): React.JSX.Element {
  const worktreeId = useNativeChatVisualOwner()?.worktreeId ?? null
  const bot = useBotForWorkspace(worktreeId)
  const group = useActiveBotGroupForRightSidebar(worktreeId)
  const home = bot ?? group
  return (
    <div className="flex flex-col gap-1.5">
      {items.map((item) => (
        <NeedsYouRow
          key={item.questionId ?? item.uid}
          item={item}
          home={home}
          ownerBotId={ownerBotId}
          // A group's id owns no item, so its rows read by the item alone.
          readAs={ownerBotId ?? bot?.id}
        />
      ))}
    </div>
  )
}

function NeedsYouRow({
  item,
  home,
  ownerBotId,
  readAs
}: {
  item: NativeChatBotAskedItem
  home: Bot | BotGroup | null
  ownerBotId: string | undefined
  readAs: string | undefined
}): React.JSX.Element {
  const t = useTranslate()
  const read = useBotItemAskRead(home?.hostId ?? null, readAs, item.uid, item.questionId)
  const state = botItemAskState(read, item.questionId)
  const waiting = state === 'waiting'
  const part = state === 'answered' ? botItemAskPartAnswered(read, item.questionId) : null
  const settled = {
    answered: () =>
      part
        ? t('bots.items.ask.answeredCount', '{{count}} of {{total}} answered', part)
        : t('components.native-chat.needsYou.answered', 'Answered'),
    done: () => t('components.native-chat.needsYou.done', 'Done'),
    canceled: () => t('components.native-chat.needsYou.canceled', 'Canceled'),
    ended: () => t('components.native-chat.needsYou.noReply', 'No reply needed')
  }
  return (
    <div data-bot-needs-you={waiting ? '' : undefined} className="flex items-center gap-2 py-1">
      {state === 'waiting' ? (
        <span className="shrink-0 rounded-full bg-agent-question/[0.12] px-1.5 py-px text-xs font-medium text-agent-question-text dark:text-agent-question">
          {t('components.native-chat.needsYou.tag', 'Needs you')}
        </span>
      ) : (
        <span className="shrink-0 py-px text-xs text-muted-foreground">{settled[state]()}</span>
      )}
      <p
        title={item.question}
        className={cn(
          'min-w-0 grow truncate text-sm',
          waiting ? 'text-chat-foreground-strong' : 'text-muted-foreground'
        )}
      >
        {botItemQuestionLine(item.question) || item.question}
      </p>
      {home ? (
        <Button
          type="button"
          size="xs"
          variant="outline"
          className="shrink-0"
          onClick={() => openBotItem(home, item.uid, ownerBotId)}
        >
          {t('components.native-chat.needsYou.open', 'Open')}
        </Button>
      ) : null}
    </div>
  )
}
