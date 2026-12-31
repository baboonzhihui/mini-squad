// Which task a member's chat was on at a moment: what tells one model call's task from another's.
import type { SessionUsageCall } from '../../shared/agent-usage/session-usage'

/** A stretch of a chat's work for one task; null when it can't be told to be one task's. */
export type TaskSpan = { from: number; to: number; taskId: string | null }

/** Antigravity's records name only the second, so a call can seem to come just before its turn. */
const CLOCK_SLACK_MS = 1_000

export type RanTurn = {
  startedAt: number
  completedAt: number | null
  taskId: string | null
  /** Messages it took in while running, each with the task it was for. */
  joined: readonly { at: number; taskId: string | null }[]
}

/** A turn's stretches: its own task's, then no one task's once it took in another's message. */
export function taskSpans(turns: readonly RanTurn[]): TaskSpan[] {
  const ordered = turns.toSorted((left, right) => left.startedAt - right.startedAt)
  return ordered.flatMap(({ startedAt: from, completedAt, taskId, joined }, index) => {
    // A turn whose end was never seen was over when the next began.
    const to = completedAt ?? ordered[index + 1]?.startedAt ?? Infinity
    const other = joined
      .filter((message) => message.taskId !== taskId)
      .reduce((first, { at }) => Math.min(first, at), Infinity)
    const mixed = Math.max(from, other)
    return taskId === null || mixed >= to
      ? [{ from, to, taskId }]
      : [
          { from, to: mixed, taskId },
          { from: mixed, to, taskId: null }
        ]
  })
}

function spanAt(spans: readonly TaskSpan[], at: number): TaskSpan | undefined {
  return (
    spans.findLast(({ from, to }) => from <= at && at <= to) ??
    spans.find(({ from }) => at < from && from - at < CLOCK_SLACK_MS) ??
    spans.findLast(({ to }) => at > to && at - to < CLOCK_SLACK_MS)
  )
}

/** The task a call was for, or null when that can't be told. */
export function taskOfCall(
  spans: readonly TaskSpan[],
  { at, threadAt, subagent }: Pick<SessionUsageCall, 'at' | 'threadAt' | 'subagent'>
): string | null {
  const now = spanAt(spans, at)
  if (!subagent) {
    return now?.taskId ?? null
  }
  // A subagent can outlive the turn that started it; while another task runs, it may be on either.
  const origin = spanAt(spans, threadAt)?.taskId ?? null
  return !now || now.taskId === origin ? origin : null
}

/** How long the spans last together inside the window, overlaps counted once. */
export function spansDuration(
  spans: readonly TaskSpan[],
  { since, until }: { since: number; until: number }
): number {
  let total = 0
  let covered = since
  for (const { from, to } of spans.toSorted((left, right) => left.from - right.from)) {
    const start = Math.max(from, covered)
    const end = Math.min(to, until)
    if (end > start) {
      total += end - start
      covered = end
    }
  }
  return total
}
