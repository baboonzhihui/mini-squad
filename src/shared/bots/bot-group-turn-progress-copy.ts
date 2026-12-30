import type { AgentToolPreviewFields } from '../agent-status/presentation/agent-tool-preview'
import { formatAgentToolPreviewLine } from '../agent-status/presentation/agent-tool-preview'
import {
  botGroupTurnStall,
  botToolStep,
  type BotGroupTurnPhase,
  type BotGroupTurnProgress
} from './bot-group-turn-progress'

type Translate = (key: string, fallback: string, values?: Record<string, unknown>) => string

/** Work shorter than this is not worth its own line once it is over. */
const MIN_STAGE_MS = 10_000

export type BotGroupTurnProgressLines = {
  /** What is behind it; `ms` is the time it took. */
  done: { phase: BotGroupTurnPhase; text: string; ms: number }[]
  now: { text: string; detail: string | null; ms: number | null }
  /** Said only when it looks stuck. */
  stall: string | null
}

function doneText(
  phase: BotGroupTurnPhase,
  ms: number,
  changedFiles: number,
  t: Translate
): string | null {
  switch (phase) {
    case 'editing':
      return changedFiles > 0
        ? t('bots.groups.progress.changed', 'Changed {{count}} files', {
            count: changedFiles,
            defaultValue_one: 'Changed {{count}} file'
          })
        : null
    case 'looking':
      return ms >= MIN_STAGE_MS ? t('bots.groups.progress.looked', 'Looked into it') : null
    case 'checking':
      return ms >= MIN_STAGE_MS ? t('bots.groups.progress.checked', 'Ran checks') : null
    case 'thinking':
    case 'running':
      return null
  }
}

function nowText(
  step: { phase: BotGroupTurnPhase; command: boolean } | null,
  t: Translate
): string {
  // Reading by command is still running one; only the finished stage calls it looking.
  switch (step?.phase === 'looking' && step.command ? 'running' : step?.phase) {
    case undefined:
      return t('bots.groups.progress.received', 'Got it, reading the task…')
    case 'thinking':
      return t('bots.groups.progress.thinking', 'Thinking')
    case 'looking':
      return t('bots.groups.progress.looking', 'Looking into it')
    case 'editing':
      return t('bots.groups.progress.editing', 'Making changes')
    case 'checking':
      return t('bots.groups.progress.checking', 'Running checks')
    case 'running':
      return t('bots.groups.progress.running', 'Running a command')
  }
}

/** `status` in people's words where it only names a tool and its input, for a bot's row. */
export function botRowStatusText(
  status: string | null,
  entry: AgentToolPreviewFields,
  t: Translate
): string | null {
  if (!status || !entry.toolName || status !== formatAgentToolPreviewLine(entry, false)) {
    return status
  }
  const step = botToolStep(entry.toolName, entry.toolInput)
  return step ? [nowText(step, t), step.detail].filter(Boolean).join(' · ') : status
}

/** A running turn's progress in words, for both apps. */
export function botGroupTurnProgressLines(
  progress: BotGroupTurnProgress,
  now: number,
  t: Translate
): BotGroupTurnProgressLines {
  const { stages, current, asking, changedFiles } = progress
  const stall = botGroupTurnStall(progress, now)
  const minutes = stall ? Math.floor(stall.ms / 60_000) : 0
  return {
    done: stages.flatMap(({ phase, ms }) => {
      const text = phase === current?.phase ? null : doneText(phase, ms, changedFiles, t)
      return text ? [{ phase, text, ms }] : []
    }),
    now: asking
      ? { text: t('bots.groups.progress.asking', 'Waiting for you'), detail: null, ms: null }
      : {
          text: nowText(current, t),
          detail: current?.detail ?? null,
          // Another computer's clock can run a little ahead.
          ms: current ? Math.max(0, now - current.since) : null
        },
    stall:
      stall?.kind === 'long-command'
        ? t('bots.groups.progress.longCommand', 'This command has run for {{minutes}} minutes', {
            minutes
          })
        : stall
          ? t('bots.groups.progress.quiet', 'Nothing new for {{minutes}} minutes', { minutes })
          : null
  }
}
