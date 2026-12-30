import { useMemo, useState } from 'react'
import { ChevronDown, ChevronRight, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { LoadingSpinner } from '@/components/ui/LoadingSpinner'
import { SQUAD_MANAGER_TITLE } from '../../../../shared/bots/squad-manager'
import { stripSquadManagerBlocks } from '../../../../shared/bots/squad-manager-reply'
import { ownBotHost } from '@/lib/bot-hosts'
import type { RuntimeFileOperationArgs } from '@/runtime/files/runtime-file-client-types'
import type { NativeChatMessage } from '../../../../shared/native-chat/native-chat-types'
import { MessageRow } from '../native-chat/messages/rows/NativeChatMessageRow'
import { SquadManagerFace } from './SquadManagerFace'
import { SquadManagerMessageText } from './SquadManagerMessageText'
import { type SquadUiMessage, WELCOME_MESSAGE_ID } from './squad-manager-messages'
import { useSquadManagerProfile } from './squad-manager-profile-store'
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
  const { name } = useSquadManagerProfile()
  return (
    <div className="mx-auto max-w-3xl space-y-1.5">
      <div className="flex items-center gap-2 text-xs text-muted-foreground">
        <SquadManagerFace className="size-6 rounded-md" />
        <span className="font-medium">{name}</span>
        <span className="tabular-nums">{note}</span>
      </div>
      {children}
    </div>
  )
}

/** The owner's words as any chat draws them: images as thumbnails, files as named links. */
function OwnerMessage({ message }: { message: SquadUiMessage }): React.JSX.Element {
  const row = useMemo(
    (): NativeChatMessage => ({
      id: message.id,
      role: 'user',
      blocks: [
        ...(message.text ? [{ type: 'text' as const, text: message.text }] : []),
        ...(message.images ?? []).map(({ path, name }) => ({
          type: 'image-ref' as const,
          path,
          alt: name
        }))
      ],
      timestamp: message.createdAt,
      source: 'transcript'
    }),
    [message]
  )
  return (
    <MessageRow
      message={row}
      expandSignal={false}
      structuredAttachments
      runtimeContext={OWN_FILES}
      onScrollMessageToTop={scrollIntoView}
    />
  )
}

/** The manager runs on this computer, and its files are read by their full paths. */
const OWN_FILES: RuntimeFileOperationArgs = {
  target: ownBotHost().target,
  worktreeId: null,
  worktreePath: null
}

const scrollIntoView = (row: HTMLElement): void => row.scrollIntoView({ block: 'start' })

function Message({ message }: { message: SquadUiMessage }): React.JSX.Element {
  const { name } = useSquadManagerProfile()
  const { card, cardError, displayText, memory } = message
  if (message.role === 'user') {
    return (
      // The manager answers the whole conversation, so its rows offer no Reply.
      <div className="mx-auto max-w-3xl [&_[data-native-chat-reply-action]]:hidden">
        <OwnerMessage message={message} />
      </div>
    )
  }
  // A waiting card with words needs no line of its own: it shows below them.
  const cardLine = card && (card.state !== 'waiting' || !displayText)
  return (
    <ManagerFrame note={timeOf(message.createdAt)}>
      {displayText ? <SquadManagerMessageText text={displayText} /> : null}
      {message.id === WELCOME_MESSAGE_ID && name === SQUAD_MANAGER_TITLE ? (
        <p className="text-xs text-muted-foreground">
          想给我起个名字也可以：点页面上方的名字就能改，或者直接告诉我。
        </p>
      ) : null}
      {cardLine ? (
        <p className="text-xs text-muted-foreground">{CARD_LINES[card.kind][card.state]}</p>
      ) : null}
      {memory?.name ? (
        <p className="text-xs text-muted-foreground">已改名为：{memory.name}</p>
      ) : null}
      {memory?.nameError ? (
        <p role="alert" className="text-xs break-words text-status-warning-text">
          没有改名：{memory.nameError}
        </p>
      ) : null}
      {memory?.remember.length ? (
        <p className="text-xs text-muted-foreground">已记住：{memory.remember.join('；')}</p>
      ) : null}
      {memory?.forget.length ? (
        <p className="text-xs text-muted-foreground">已忘掉：{memory.forget.join('；')}</p>
      ) : null}
      {cardError ? (
        <p role="alert" className="text-xs break-words text-status-warning-text">
          这次的确认卡片格式不对，没有显示出来。可以让它重新生成。（{cardError}）
        </p>
      ) : null}
    </ManagerFrame>
  )
}

/** What the manager judged in groups between two messages: the newest, with the rest on request. */
function JudgedRecords({ records }: { records: readonly SquadUiMessage[] }): React.JSX.Element {
  const [open, setOpen] = useState(false)
  const shown = open ? records : records.slice(-1)
  return (
    <div className="mx-auto max-w-3xl space-y-1 text-xs break-words text-muted-foreground">
      {records.length > 1 ? (
        <Button
          type="button"
          variant="ghost"
          size="xs"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {open ? <ChevronDown /> : <ChevronRight />}
          群组交接记录 {records.length} 条
        </Button>
      ) : null}
      {shown.map((record) => (
        <p key={record.id} className="px-2">
          <span className="mr-2 tabular-nums">{timeOf(record.createdAt)}</span>
          {record.displayText}
        </p>
      ))}
    </div>
  )
}

/** The conversation with each run of records in one place. */
function timelineParts(messages: readonly SquadUiMessage[]): SquadUiMessage[][] {
  const parts: SquadUiMessage[][] = []
  for (const message of messages) {
    const last = parts.at(-1)
    if (message.record && last?.[0].record) {
      last.push(message)
    } else {
      parts.push([message])
    }
  }
  return parts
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
  const { name } = useSquadManagerProfile()
  const { booting, initError, messages, early, sending, streamingText, sendError } = chat
  return (
    <div
      ref={timelineRef}
      className="scrollbar-sleek flex-1 space-y-5 overflow-y-auto px-2.5 py-5 [scrollbar-gutter:stable_both-edges]"
    >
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
          <span className="min-w-0 break-words">
            没有连上{name}：{initError}
          </span>
          <Button type="button" variant="outline" size="xs" onClick={() => void chat.loadSession()}>
            <RefreshCw />
            重试
          </Button>
        </div>
      ) : null}
      {!booting && !initError
        ? timelineParts(messages).map((part) =>
            part[0].record ? (
              <JudgedRecords key={part[0].id} records={part} />
            ) : (
              <Message key={part[0].id} message={part[0]} />
            )
          )
        : null}
      {early ? <Message message={early} /> : null}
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
