import { useContext, useState } from 'react'
import {
  ArrowRight,
  ArrowRightLeft,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  FileCode2,
  ShieldAlert,
  Target,
  type LucideIcon
} from 'lucide-react'
import CommentMarkdown from '@/components/comment-markdown/CommentMarkdown'
import {
  isSquadHandoffPath,
  type SquadHandoffPayload
} from '../../../../shared/squad/handoff-protocol'
import { NativeChatTranscriptScrollContext } from '../native-chat/viewport/scroll/native-chat-transcript-scroll-context'

function HandoffText({ text }: { text: string }): React.JSX.Element {
  return (
    <CommentMarkdown
      content={text}
      variant="compact"
      // Compact code blocks scroll in a short box; here the whole block has to be readable.
      className="text-xs leading-relaxed [&_pre]:max-h-none [&_pre]:whitespace-pre-wrap [&_pre]:[overflow-wrap:anywhere]"
    />
  )
}

function HandoffField({
  icon: Icon,
  label,
  children
}: {
  icon: LucideIcon
  label: string
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <div className="min-w-0 space-y-0.5">
      <dt className="flex items-center gap-1.5 font-medium text-muted-foreground">
        <Icon className="size-3 shrink-0" />
        {label}
      </dt>
      <dd className="min-w-0 pl-4 text-foreground">{children}</dd>
    </div>
  )
}

/** 群聊里的 6 字段定向交接卡片：默认折叠，只显示交给谁和目标；展开看全部字段。 */
export function SquadHandoffCard({
  payload,
  recipients
}: {
  payload: SquadHandoffPayload
  /** 这次交接叫到的成员名。 */
  recipients: readonly string[]
}): React.JSX.Element {
  const [expanded, setExpanded] = useState(false)
  const transcriptScroll = useContext(NativeChatTranscriptScrollContext)
  const goal = payload.goal.replace(/[`*]/g, '')
  const Chevron = expanded ? ChevronDown : ChevronRight

  return (
    <div
      data-squad-handoff-card
      // One width open or closed, so toggling never resizes the bubble.
      className="w-[32rem] max-w-full min-w-full rounded-lg border border-primary/25 bg-primary/[0.04] text-xs"
    >
      <button
        type="button"
        aria-expanded={expanded}
        onClick={() => {
          // Opening by hand stops following the end, so the header stays put and opens downward.
          if (!expanded) {
            transcriptScroll?.readerLeavesEnd()
          }
          setExpanded(!expanded)
        }}
        className="flex w-full items-start gap-2 rounded-lg px-3.5 py-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
      >
        <span className="min-w-0 flex-1 space-y-1.5">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span className="inline-flex shrink-0 items-center gap-1 rounded bg-primary/15 px-1.5 py-0.5 text-2xs font-medium text-primary">
              <ArrowRightLeft className="size-3" />
              定向交接摘要
            </span>
            {recipients.length > 0 ? (
              <span className="inline-flex min-w-0 items-center gap-1 font-medium text-foreground">
                <ArrowRight aria-hidden className="size-3 shrink-0 text-muted-foreground" />
                <span className="min-w-0 [overflow-wrap:anywhere]">
                  {recipients.map((name) => `@${name}`).join(' ')}
                </span>
              </span>
            ) : null}
          </span>
          {expanded ? null : (
            <span
              title={goal}
              className="line-clamp-3 leading-relaxed text-foreground [overflow-wrap:anywhere]"
            >
              {goal}
            </span>
          )}
        </span>
        <Chevron className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
      </button>

      {expanded ? (
        <dl className="mx-3.5 space-y-2 border-t border-border/50 pt-2.5 pb-3 leading-relaxed">
          <HandoffField icon={Target} label="目标">
            <HandoffText text={payload.goal} />
          </HandoffField>
          <HandoffField icon={CheckCircle2} label="已完成">
            <HandoffText text={payload.completed} />
          </HandoffField>
          <HandoffField icon={FileCode2} label="变更文件">
            <div className="flex flex-wrap gap-1.5">
              {payload.changedFiles.map((file) =>
                isSquadHandoffPath(file) ? (
                  <code
                    key={file}
                    className="max-w-full min-w-0 rounded border border-border/70 bg-muted/50 px-1.5 py-0.5 font-mono text-2xs text-foreground [overflow-wrap:anywhere]"
                  >
                    {file}
                  </code>
                ) : (
                  <div key={file} className="w-full">
                    <HandoffText text={file} />
                  </div>
                )
              )}
            </div>
          </HandoffField>
          <HandoffField icon={ArrowRightLeft} label="待接力事项">
            <HandoffText text={payload.nextAction} />
          </HandoffField>
          <HandoffField icon={ShieldAlert} label="约束与边界">
            <HandoffText text={payload.constraints} />
          </HandoffField>
          <HandoffField icon={CheckCircle2} label="验收标准">
            <HandoffText text={payload.acceptanceCriteria} />
          </HandoffField>
        </dl>
      ) : null}
    </div>
  )
}
