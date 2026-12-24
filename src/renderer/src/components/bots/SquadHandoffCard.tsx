import { useState } from 'react'
import {
  ArrowRightLeft,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  FileCode2,
  ShieldAlert,
  Target
} from 'lucide-react'
import CommentMarkdown from '@/components/comment-markdown/CommentMarkdown'
import {
  isSquadHandoffPath,
  type SquadHandoffPayload
} from '../../../../shared/squad/handoff-protocol'

function HandoffText({ text }: { text: string }): React.JSX.Element {
  return <CommentMarkdown content={text} variant="compact" className="text-xs leading-relaxed" />
}

/**
 * 群聊 6 字段结构化定向交接卡片：
 * 当 Bot 回复中包含符合 6 字段协议的 JSON 块或 Markdown 列表时自动渲染，
 * 方便用户与下游成员一眼扫清交接目标、已完成进展、变更文件与验收标准。
 */
export function SquadHandoffCard({ payload }: { payload: SquadHandoffPayload }): React.JSX.Element {
  const [expanded, setExpanded] = useState(true)

  return (
    <div
      data-squad-handoff-card
      className="rounded-lg border border-primary/25 bg-primary/[0.04] px-3.5 py-2.5 text-xs"
    >
      <button
        type="button"
        onClick={() => setExpanded((current) => !current)}
        className="flex w-full items-center gap-2 text-left"
      >
        <span className="inline-flex shrink-0 items-center gap-1 rounded bg-primary/15 px-1.5 py-0.5 text-[11px] font-medium text-primary">
          <ArrowRightLeft className="size-3" />
          定向交接摘要
        </span>
        <span className="min-w-0 flex-1 truncate font-medium text-foreground">
          {payload.goal.replace(/[`*]/g, '')}
        </span>
        {expanded ? (
          <ChevronDown className="size-3.5 shrink-0 text-muted-foreground" />
        ) : (
          <ChevronRight className="size-3.5 shrink-0 text-muted-foreground" />
        )}
      </button>

      {expanded ? (
        <dl className="mt-2.5 grid gap-2 border-t border-border/50 pt-2.5 text-xs leading-relaxed">
          <div className="grid gap-0.5">
            <dt className="flex items-center gap-1.5 font-medium text-muted-foreground">
              <Target className="size-3 text-primary/80" />
              目标
            </dt>
            <dd className="pl-4 text-foreground">
              <HandoffText text={payload.goal} />
            </dd>
          </div>

          <div className="grid gap-0.5">
            <dt className="flex items-center gap-1.5 font-medium text-muted-foreground">
              <CheckCircle2 className="size-3 text-emerald-500/80" />
              已完成
            </dt>
            <dd className="pl-4 text-foreground">
              <HandoffText text={payload.completed} />
            </dd>
          </div>

          <div className="grid gap-1">
            <dt className="flex items-center gap-1.5 font-medium text-muted-foreground">
              <FileCode2 className="size-3 text-sky-400/80" />
              变更文件
            </dt>
            <dd className="flex flex-wrap gap-1.5 pl-4">
              {payload.changedFiles.map((file) =>
                isSquadHandoffPath(file) ? (
                  <code
                    key={file}
                    className="rounded border border-border/70 bg-muted/50 px-1.5 py-0.5 font-mono text-[11px] text-foreground"
                  >
                    {file}
                  </code>
                ) : (
                  <div key={file} className="w-full">
                    <HandoffText text={file} />
                  </div>
                )
              )}
            </dd>
          </div>

          <div className="grid gap-0.5">
            <dt className="flex items-center gap-1.5 font-medium text-muted-foreground">
              <ArrowRightLeft className="size-3 text-amber-400/80" />
              待接力事项
            </dt>
            <dd className="pl-4 text-foreground">
              <HandoffText text={payload.nextAction} />
            </dd>
          </div>

          <div className="grid gap-0.5">
            <dt className="flex items-center gap-1.5 font-medium text-muted-foreground">
              <ShieldAlert className="size-3 text-rose-400/80" />
              约束与边界
            </dt>
            <dd className="pl-4 text-foreground">
              <HandoffText text={payload.constraints} />
            </dd>
          </div>

          <div className="grid gap-0.5">
            <dt className="flex items-center gap-1.5 font-medium text-muted-foreground">
              <CheckCircle2 className="size-3 text-primary/80" />
              验收标准
            </dt>
            <dd className="pl-4 text-foreground">
              <HandoffText text={payload.acceptanceCriteria} />
            </dd>
          </div>
        </dl>
      ) : null}
    </div>
  )
}
