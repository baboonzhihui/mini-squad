import React from 'react'
import { Loader2, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { stripSquadManagerBlocks } from './squad-manager-contract'
import { formatSquadManagerHm } from './squad-manager-model'
import { SquadManagerMessageText } from './SquadManagerMessageText'
import type { SquadUiMessage } from './squad-manager-messages'
import type { SendErrorState } from './use-squad-manager-chat'

export function SquadManagerChatTimeline({
  timelineRef,
  booting,
  initError,
  messages,
  sending,
  streamingText,
  sendError,
  fallbackMode,
  applying,
  onRetryConnect,
  onRetrySend,
  children
}: {
  timelineRef: React.RefObject<HTMLDivElement | null>
  booting: boolean
  initError: string | null
  messages: readonly SquadUiMessage[]
  sending: boolean
  streamingText: string | null
  sendError: SendErrorState | null
  fallbackMode: boolean
  applying: boolean
  onRetryConnect: () => void
  onRetrySend: () => void
  children?: React.ReactNode
}): React.JSX.Element {
  return (
    <div ref={timelineRef} className="scrollbar-sleek flex-1 space-y-5 overflow-y-auto px-5 py-5">
      {booting ? (
        <div className="mx-auto flex max-w-3xl items-center gap-2 rounded-xl border border-border bg-card px-3.5 py-3 text-xs text-muted-foreground">
          <Loader2 className="size-3.5 animate-spin" />
          正在连接管理员会话并读取历史…
        </div>
      ) : null}

      {initError ? (
        <div
          role="alert"
          className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-2 rounded-xl border border-destructive/40 bg-destructive/10 px-3.5 py-3 text-xs text-destructive"
        >
          <span className="break-words">无法连接管理员会话：{initError}</span>
          <Button type="button" variant="outline" size="xs" onClick={onRetryConnect}>
            <RefreshCw />
            重试连接
          </Button>
        </div>
      ) : null}

      {!booting && !initError
        ? messages.map((message) =>
            message.role === 'user' ? (
              <div key={message.id} className="mx-auto max-w-3xl">
                <div className="mb-2 text-center font-mono text-[11px] text-muted-foreground">
                  {formatSquadManagerHm(new Date(message.createdAt))}
                </div>
                <div className="flex justify-end">
                  <div className="max-w-[80%] rounded-2xl rounded-tr-md border border-border bg-secondary px-4 py-2.5 text-[13.5px] leading-relaxed break-words whitespace-pre-wrap text-foreground">
                    {message.displayText}
                  </div>
                </div>
              </div>
            ) : (
              <div key={message.id} className="mx-auto max-w-3xl space-y-1.5">
                <div className="flex items-center gap-2">
                  <span className="flex size-6 items-center justify-center rounded-lg bg-primary/15 text-[10px] font-bold text-primary">
                    管
                  </span>
                  <span className="text-xs font-medium text-muted-foreground">管理员</span>
                  <span className="font-mono text-[10px] text-muted-foreground/70">
                    {formatSquadManagerHm(new Date(message.createdAt))}
                  </span>
                </div>
                {message.displayText ? (
                  <SquadManagerMessageText text={message.displayText} className="pl-0.5" />
                ) : message.proposal ? (
                  <div className="pl-0.5 text-[12px] text-muted-foreground">
                    已生成建队方案，请检查并确认：
                  </div>
                ) : message.roleAction ? (
                  <div className="pl-0.5 text-[12px] text-muted-foreground">
                    已生成角色模板变更，请检查并确认：
                  </div>
                ) : null}
                {message.proposalApplied ? (
                  <div className="ml-0.5 text-[11px] text-muted-foreground">
                    该建队方案已应用，不会再次作为待确认方案提交。
                  </div>
                ) : null}
                {message.proposalDismissed ? (
                  <div className="ml-0.5 text-[11px] text-muted-foreground">该建队方案已取消。</div>
                ) : null}
                {message.proposalError ? (
                  <div
                    role="alert"
                    className="ml-0.5 rounded-lg border border-status-warning/40 bg-status-warning/10 px-2.5 py-1.5 text-[11px] text-status-warning-foreground"
                  >
                    方案块解析失败：{message.proposalError}（未生成方案卡，可让管理员重新生成）
                  </div>
                ) : null}
                {message.roleActionApplied ? (
                  <div className="ml-0.5 text-[11px] text-muted-foreground">
                    该角色模板变更已应用，不会再次作为待确认操作提交。
                  </div>
                ) : null}
                {message.roleActionDismissed ? (
                  <div className="ml-0.5 text-[11px] text-muted-foreground">
                    该角色模板变更已取消。
                  </div>
                ) : null}
                {message.roleActionError ? (
                  <div
                    role="alert"
                    className="ml-0.5 rounded-lg border border-status-warning/40 bg-status-warning/10 px-2.5 py-1.5 text-[11px] text-status-warning-foreground"
                  >
                    角色模板变更解析失败：{message.roleActionError}
                    （未生成变更卡，可让管理员重新生成）
                  </div>
                ) : null}
              </div>
            )
          )
        : null}

      {sending ? (
        <div className="mx-auto max-w-3xl space-y-1.5">
          <div className="flex items-center gap-2">
            <span className="flex size-6 items-center justify-center rounded-lg bg-primary/15 text-[10px] font-bold text-primary">
              管
            </span>
            <span className="text-xs font-medium text-muted-foreground">管理员</span>
            <span className="font-mono text-[10px] text-muted-foreground/70">
              {fallbackMode ? '关键词降级模式' : '正在生成…'}
            </span>
          </div>
          <div className="pl-0.5">
            {streamingText ? (
              <SquadManagerMessageText
                text={stripSquadManagerBlocks(streamingText) || '…'}
                streaming
              />
            ) : (
              <span className="inline-flex items-center gap-1.5 text-[13.5px] text-muted-foreground">
                <Loader2 className="size-3.5 animate-spin" />
                正在思考…
              </span>
            )}
          </div>
        </div>
      ) : null}

      {sendError ? (
        <div
          role="alert"
          className="mx-auto max-w-3xl rounded-xl border border-destructive/40 bg-destructive/10 px-3.5 py-2.5 text-xs text-destructive"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="break-words">管理员回复失败：{sendError.message}</span>
            {sendError.prompt ? (
              <Button
                type="button"
                variant="outline"
                size="xs"
                disabled={sending || applying}
                onClick={onRetrySend}
              >
                <RefreshCw />
                重试
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}

      {children}
    </div>
  )
}
