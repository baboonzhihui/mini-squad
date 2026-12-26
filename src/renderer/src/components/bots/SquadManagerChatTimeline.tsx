import { RefreshCw, Users } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { LoadingSpinner } from '@/components/ui/LoadingSpinner'
import { stripSquadManagerBlocks } from '../../../../shared/bots/squad-manager-reply'
import { SquadManagerMessageText } from './SquadManagerMessageText'
import type { SquadUiMessage } from './squad-manager-messages'
import type { useSquadManagerChat } from './use-squad-manager-chat'

const CARD_LINES = {
  group: { waiting: '请确认下面的建群方案。', applied: '已建群。', dismissed: '已取消建群。' },
  bots: { waiting: '请确认下面的改动。', applied: '改动已完成。', dismissed: '已取消改动。' }
} as const

function timeOf(at: number): string {
  return new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
}

function ManagerFrame({
  note,
  children
}: {
  note: string
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <div className="mx-auto max-w-3xl space-y-1.5">
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <span className="flex size-6 items-center justify-center rounded-md bg-primary/15 text-primary">
          <Users className="size-3.5" />
        </span>
        <span className="font-medium">管理员</span>
        <span className="tabular-nums">{note}</span>
      </div>
      {children}
    </div>
  )
}

function Message({ message }: { message: SquadUiMessage }): React.JSX.Element {
  const { card, cardError, displayText, memory } = message
  if (message.role === 'user') {
    return (
      <div className="mx-auto flex max-w-3xl justify-end">
        <div className="max-w-[80%] rounded-2xl rounded-tr-md border border-border bg-secondary px-4 py-2.5 text-sm leading-relaxed break-words whitespace-pre-wrap">
          {displayText}
        </div>
      </div>
    )
  }
  // A waiting card with words needs no line of its own: it shows below them.
  const cardLine = card && (card.state !== 'waiting' || !displayText)
  return (
    <ManagerFrame note={timeOf(message.createdAt)}>
      {displayText ? <SquadManagerMessageText text={displayText} /> : null}
      {cardLine ? (
        <p className="text-xs text-muted-foreground">{CARD_LINES[card.kind][card.state]}</p>
      ) : null}
      {memory?.remember.length ? (
        <p className="text-xs text-muted-foreground">已记住：{memory.remember.join('；')}</p>
      ) : null}
      {memory?.forget.length ? (
        <p className="text-xs text-muted-foreground">已忘掉：{memory.forget.join('；')}</p>
      ) : null}
      {cardError ? (
        <p role="alert" className="text-xs break-words text-status-warning-text">
          这次的确认卡片格式不对，没有显示出来。可以让管理员重新生成。（{cardError}）
        </p>
      ) : null}
    </ManagerFrame>
  )
}

export function SquadManagerChatTimeline({
  timelineRef,
  chat,
  applying,
  children
}: {
  timelineRef: React.RefObject<HTMLDivElement | null>
  chat: ReturnType<typeof useSquadManagerChat>
  applying: boolean
  /** The waiting cards, after the newest message. */
  children?: React.ReactNode
}): React.JSX.Element {
  const { booting, initError, messages, sending, streamingText, sendError } = chat
  return (
    <div ref={timelineRef} className="scrollbar-sleek flex-1 space-y-5 overflow-y-auto px-5 py-5">
      {booting ? (
        <p className="mx-auto flex max-w-3xl items-center gap-2 text-xs text-muted-foreground">
          <LoadingSpinner className="size-3.5" />
          正在读取对话…
        </p>
      ) : null}
      {initError ? (
        <div
          role="alert"
          className="mx-auto flex max-w-3xl items-center justify-between gap-3 text-xs text-destructive"
        >
          <span className="min-w-0 break-words">没有连上管理员：{initError}</span>
          <Button type="button" variant="outline" size="xs" onClick={() => void chat.loadSession()}>
            <RefreshCw />
            重试
          </Button>
        </div>
      ) : null}
      {!booting && !initError
        ? messages.map((message) => <Message key={message.id} message={message} />)
        : null}
      {sending ? (
        <ManagerFrame note="正在回答…">
          {streamingText ? (
            <SquadManagerMessageText
              text={stripSquadManagerBlocks(streamingText) || '…'}
              streaming
            />
          ) : (
            <LoadingSpinner className="size-3.5" />
          )}
        </ManagerFrame>
      ) : null}
      {sendError ? (
        <div
          role="alert"
          className="mx-auto flex max-w-3xl items-center justify-between gap-3 text-xs text-destructive"
        >
          <span className="min-w-0 break-words">{sendError.message}</span>
          <Button
            type="button"
            variant="outline"
            size="xs"
            disabled={sending || applying || chat.unavailable !== null}
            onClick={chat.retryLastSend}
          >
            <RefreshCw />
            重试
          </Button>
        </div>
      ) : null}
      {children}
    </div>
  )
}
