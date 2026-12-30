// A to-do of this room that waits on its owner, asked above the message box as the agent's own
// question tool is. The side panel shows the same ask: an answer in either place ends both.
import { useCallback, useEffect, useMemo, useState } from 'react'
import { toast } from 'sonner'
import { useTranslate } from '@/i18n/use-translate'
import type { Bot } from '../../../../shared/bot-types'
import { botGroupSessionIds, type BotGroup } from '../../../../shared/bots/bot-group'
import {
  botItemAskAnswer,
  botItemAskPrompt,
  type BotItemOpenAsk
} from '../../../../shared/bots/bot-item-ask-card'
import type { BotItem } from '../../../../shared/bots/bot-items'
import { NativeChatQuestionCard } from '../native-chat/prompts/NativeChatQuestionCard'
import { NativeChatPromptCollapseToggle } from '../native-chat/prompts/NativeChatPromptCollapse'
import { openBotItem } from './items/bot-item-open'
import { commentOnBotItem, useBotChatItems } from './items/use-bot-items'
import { useBotGroupMembers } from './use-bot-group-members'

type Waiting = { bot: Bot; item: BotItem; ask: BotItemOpenAsk }

function openAskOf(item: BotItem): BotItemOpenAsk | null {
  const { question } = item
  if (item.status !== 'needs_you' || !question) {
    return null
  }
  // One asked in prose has no lines: its words are the question, answered in the owner's own.
  const decisions = question.decisions?.length
    ? question.decisions
    : [{ question: question.text, replies: [] }]
  return {
    askId: question.eventId,
    shape: { body: '', decisions },
    open: decisions.map((_, index) => index)
  }
}

function MemberAsks({
  bot,
  chatIds,
  report
}: {
  bot: Bot
  chatIds: readonly string[]
  report: (botId: string, waiting: readonly Waiting[]) => void
}): null {
  const { read } = useBotChatItems(bot, chatIds)
  const items = read?.items
  useEffect(() => {
    report(
      bot.id,
      (items ?? []).flatMap((item) => {
        const ask = openAskOf(item)
        return ask ? [{ bot, item, ask }] : []
      })
    )
  }, [bot, items, report])
  useEffect(() => () => report(bot.id, []), [bot.id, report])
  return null
}

export function BotGroupItemAskDock({
  group,
  hidden
}: {
  group: BotGroup
  /** The agent's own question or approval shows here first. */
  hidden: boolean
}): React.JSX.Element {
  const members = useBotGroupMembers(group)
  const chatIds = useMemo(
    () => [...new Set(botGroupSessionIds([group, ...(group.threads ?? [])]))],
    [group]
  )
  const [byBot, setByBot] = useState<ReadonlyMap<string, readonly Waiting[]>>(new Map())
  const report = useCallback((botId: string, waiting: readonly Waiting[]) => {
    setByBot((current) =>
      waiting.length === 0 && !current.has(botId) ? current : new Map(current).set(botId, waiting)
    )
  }, [])
  /** Answered here; the list still shows it until it is read again. */
  const [answered, setAnswered] = useState<ReadonlySet<string>>(new Set())
  const waiting = members
    .flatMap((bot) => byBot.get(bot.id) ?? [])
    .filter(({ ask }) => !answered.has(ask.askId))
    .toSorted((a, b) => a.item.lastActivityAt - b.item.lastActivityAt)
  const first = waiting[0]
  return (
    <>
      {members.map((bot) => (
        <MemberAsks key={bot.id} bot={bot} chatIds={chatIds} report={report} />
      ))}
      {first && !hidden ? (
        <ItemAsk
          key={first.ask.askId}
          group={group}
          waiting={first}
          count={waiting.length}
          onAnswered={() => setAnswered((ids) => new Set(ids).add(first.ask.askId))}
        />
      ) : null}
    </>
  )
}

function ItemAsk({
  group,
  waiting: { bot, item, ask },
  count,
  onAnswered
}: {
  group: BotGroup
  waiting: Waiting
  count: number
  onAnswered: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const [folded, setFolded] = useState(false)
  const [sending, setSending] = useState(false)
  const gist = item.question?.decisions?.length ? item.question.gist : null
  const answer = async (selections: Parameters<typeof botItemAskAnswer>[1]): Promise<void> => {
    const { text, skipped } = botItemAskAnswer(ask, selections)
    if (!text || sending) {
      return
    }
    setSending(true)
    try {
      await commentOnBotItem(bot, item.uid, text, [], undefined, ask.askId, false, [], skipped)
      onAnswered()
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error))
    }
    setSending(false)
  }
  return (
    <div className="flex min-h-0 shrink flex-col">
      <div className="mx-auto flex w-full max-w-3xl shrink-0 items-center gap-1.5 px-4 text-xs text-chat-foreground-faint">
        <span className="shrink-0">
          {bot.name} {t('bots.groups.needsYou', '· Needs you')}
        </span>
        <button
          type="button"
          className="min-w-0 truncate rounded-sm outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring/50"
          onClick={() => openBotItem(group, item.uid, bot.id)}
        >
          {item.title}
        </button>
        {count > 1 ? <span className="shrink-0 tabular-nums">1/{count}</span> : null}
        {folded ? (
          <span className="ml-auto">
            <NativeChatPromptCollapseToggle expanded={false} onToggle={() => setFolded(false)} />
          </span>
        ) : null}
      </div>
      {folded ? null : (
        <NativeChatQuestionCard
          prompt={botItemAskPrompt(ask)}
          memoryKey={ask.askId}
          isSubmitting={sending}
          onAnswer={(selections) => void answer(selections)}
          onCollapse={() => setFolded(true)}
          look={
            gist
              ? { header: <p className="px-3 pt-2 text-xs text-muted-foreground">{gist}</p> }
              : undefined
          }
        />
      )}
    </div>
  )
}
