// What a member's running turn is doing now and has done so far, read from its own steps: the group
// shows it while the bot itself says little. Desktop and phone share this reading.
import type {
  AgentJournalRenderItem,
  AgentJournalToolCallItem
} from '../agent-session/journal/agent-session-journal-types'
import { isBackgroundTaskBlock } from '../native-chat/native-chat-types'
import { nativeChatToolCategory } from '../native-chat/tools/native-chat-tool-icon'
import { nativeChatFullCommand } from '../native-chat/tools/native-chat-tool-input-text'
import { toolFilePath } from '../native-chat/tools/native-chat-tool-summary'

export type BotGroupTurnPhase = 'thinking' | 'looking' | 'editing' | 'checking' | 'running'

export type BotGroupTurnProgress = {
  /** Each kind of work it has done, in the order it first did it, with the time spent on it. */
  stages: { phase: BotGroupTurnPhase; ms: number }[]
  /** Null before its first step. */
  current: {
    phase: BotGroupTurnPhase
    /** The file's name, or the command. */
    detail: string | null
    /** The step is a shell command, even one that only reads. */
    command: boolean
    since: number
    /** A command is under way, which can say nothing for minutes. */
    commandRunning: boolean
  } | null
  /** It waits for its owner's answer or approval. */
  asking: boolean
  changedFiles: number
  lastActivityAt: number
}

/** Nothing new for this long reads as stuck. */
const QUIET_MS = 3 * 60_000
/** A command may take this long before it is worth a word: full checks take minutes. */
const LONG_COMMAND_MS = 10 * 60_000
const DETAIL_CHARS = 60

type Step = { phase: BotGroupTurnPhase; detail: string | null; at: number; command: boolean }

/** A test, lint or build run through its runner, or by its own name. */
const CHECK_COMMAND =
  /^(?:(?:pnpm|npm|yarn|npx|bunx?|node|deno|python3?|uv|poetry|cargo|go|make|just|mvn|\S*gradlew?|dotnet|bundle|rake|composer|php|swift|xcodebuild)\b.*\b(?:tests?|check\S*|lint\S*|typecheck|tsc|vitest|jest|pytest|playwright|mypy|ruff|clippy|vet|verify\S*|build|compile)\b|(?:vitest|jest|pytest|playwright|tsc|eslint|oxlint|mypy|ruff|xcodebuild)\b)/i
const LOOK_COMMAND =
  /^(?:ls|dir|cat|head|tail|find|rg|grep|wc|pwd|tree|stat|type|sed -n|select-string|get-\w+|git (?:status|diff|log|show|branch|grep|blame|ls-files))\b/i
/** `cd x && y`, `$env:A='1'; y`, `A=1 y`, a script's encoding and literals set first: what runs is `y`.
 *  A bot's row has its lines joined by spaces, so a space ends each of these too. */
const COMMAND_LEAD =
  /^(?:(?:(?:cd(?:\s+\/d)?|set-location|pushd)\s+(?:'[^']*'|"[^"]*"|[^;&\s]+)|(?:(?:\$env:\w+|\$\w+|\[console\]::\w+)\s*=\s*)+(?:'[^']*'|"[^"]*"|\[[\w.]+\](?:::\w+)*(?:\([^)]*\))?|[\d.]+|\$(?:true|false|null)\b))(?:\s*(?:;|&&)\s*|\s+)|(?:\$env:\w+\s*=\s*[^;&\r\n]+|export\s+\w+=[^;&\s]*)\s*(?:;|&&|\r?\n)\s*|\w+=(?:'[^']*'|"[^"]*"|\S*)\s+)/i
/** What is left of such a lead once a row cut it short. */
const CUT_LEAD = /^(?:(?:\$[\w:]+|\[console\]::\w*)\s*(?:=|$)|(?:cd|set-location|pushd)\s)[^;&]*…$/i
/** A tool's raw input, which names nothing a person knows. */
const RAW_INPUT = /^[{[]\s*(?:["}\]]|$)/
/** Antigravity's own file describing an MCP tool; its name reads as the owner's work. */
const TOOL_GUIDE_PATH = /[\\/]agy-sessions[\\/][^\\/]+[\\/]mcp[\\/]/

function bareCommand(text: string): string {
  let command = text.trim()
  for (let next = command.replace(COMMAND_LEAD, ''); next !== command;) {
    command = next
    next = command.replace(COMMAND_LEAD, '')
  }
  return command
}

function commandStep(text: string): Pick<Step, 'phase' | 'detail' | 'command'> {
  const command = bareCommand(text)
  const first = command.split(/\r?\n/, 1)[0].trim()
  const line = RAW_INPUT.test(first) || CUT_LEAD.test(first) ? '' : first
  return {
    phase: LOOK_COMMAND.test(command)
      ? 'looking'
      : CHECK_COMMAND.test(line)
        ? 'checking'
        : 'running',
    detail: line.length > DETAIL_CHARS ? `${line.slice(0, DETAIL_CHARS - 1).trimEnd()}…` : line,
    command: true
  }
}

/** A shell tool of the owner's own that takes several commands at once: a check among them names it. */
function batchStep(input: unknown): Pick<Step, 'phase' | 'detail' | 'command'> | null {
  const batch = input !== null && typeof input === 'object' && 'cmds' in input ? input.cmds : null
  const steps = Array.isArray(batch)
    ? batch.flatMap((command) => (typeof command === 'string' ? [commandStep(command)] : []))
    : []
  return (
    steps.find(({ phase }) => phase === 'checking') ??
    steps.find(({ phase }) => phase === 'running') ??
    steps[0] ??
    null
  )
}

const fileName = (path: string): string => path.split(/[\\/]/).findLast(Boolean) ?? path
const fileKey = (path: string): string =>
  path
    .replaceAll('\\', '/')
    .replace(/^\/(?=[a-z]:)/i, '')
    .toLowerCase()

function toolStep(
  call: AgentJournalToolCallItem
): Pick<Step, 'phase' | 'detail' | 'command'> | null {
  const path = toolFilePath(call.input)
  switch (nativeChatToolCategory(call.name, call.mcpIdentity, call.input)) {
    case 'read':
    case 'search':
    case 'listFiles':
    case 'webSearch':
      return {
        phase: 'looking',
        detail: path && !TOOL_GUIDE_PATH.test(path) ? fileName(path) : null,
        command: false
      }
    case 'fileChange':
      return { phase: 'editing', detail: path && fileName(path), command: false }
    case 'unknown':
      return commandStep(nativeChatFullCommand(call.input) ?? '')
    case 'todoList':
      return null
    case 'mcpToolCall':
    case 'other':
    case null:
      return batchStep(call.input) ?? { phase: 'running', detail: null, command: false }
    case 'browser':
    case 'subAgentActivity':
      return { phase: 'running', detail: null, command: false }
  }
}

/** What a status row's tool line says a bot is doing; null for a tool that says nothing of it. */
export function botToolStep(
  toolName: string,
  toolInput: string | null | undefined
): { phase: BotGroupTurnPhase; detail: string | null; command: boolean } | null {
  const input = toolInput?.trim() ?? ''
  const text = RAW_INPUT.test(input) ? '' : input
  const step = toolStep({
    kind: 'tool-call',
    name: toolName,
    // The row flattens the input to its command or path; an MCP tool's is neither.
    input: { command: text, path: text },
    state: 'running'
  })
  return step && { ...step, detail: step.detail || null }
}

/** Null when `items` hold no turn that is running. */
export function botGroupTurnProgress(
  items: readonly AgentJournalRenderItem[]
): BotGroupTurnProgress | null {
  const steps: Step[] = []
  const changed = new Set<string>()
  const live: Step[] = []
  let asking = false
  let lastActivityAt = 0
  let running = false
  for (const { body, observedAt } of items) {
    lastActivityAt = Math.max(lastActivityAt, observedAt)
    if (body.kind === 'turn') {
      running ||= body.state === 'running'
    } else if (body.kind === 'approval' || body.kind === 'question') {
      asking ||= body.resolution.state === 'pending'
    } else if (body.kind === 'diff') {
      for (const path of body.paths ?? [body.path]) {
        changed.add(fileKey(path))
      }
    } else if (body.kind === 'tool-call') {
      const read = toolStep(body)
      if (read) {
        const step = { ...read, at: observedAt }
        steps.push(step)
        if (body.state === 'running') {
          live.push(step)
        }
        const path =
          read.phase === 'editing' && body.state !== 'failed' ? toolFilePath(body.input) : null
        if (path) {
          changed.add(fileKey(path))
        }
      }
    } else if (body.kind === 'message') {
      lastActivityAt = Math.max(lastActivityAt, body.completedAt ?? 0)
      // Long thought between steps is its own work, not more of the step before it.
      if (body.role === 'reasoning') {
        steps.push({ phase: 'thinking', detail: null, at: observedAt, command: false })
      }
      for (const task of body.blocks.filter(isBackgroundTaskBlock)) {
        lastActivityAt = Math.max(lastActivityAt, task.settledAt ?? 0)
        const at = task.startedAt ?? observedAt
        if (task.kind === 'command' && ['working', 'monitoring', 'waiting'].includes(task.state)) {
          live.push({ ...commandStep(task.label), at })
        }
      }
    }
  }
  if (!running) {
    return null
  }
  return {
    stages: stagesOf(steps),
    current: currentOf(steps, live.at(-1)),
    asking,
    changedFiles: changed.size,
    lastActivityAt
  }
}

/** A step lasts until the next one starts; the last one's time is the caller's clock to tell. */
function stagesOf(steps: readonly Step[]): BotGroupTurnProgress['stages'] {
  const spent = new Map<BotGroupTurnPhase, number>()
  steps.forEach((step, index) => {
    const next = steps[index + 1]
    spent.set(step.phase, (spent.get(step.phase) ?? 0) + Math.max(0, next ? next.at - step.at : 0))
  })
  return [...spent].map(([phase, ms]) => ({ phase, ms }))
}

function currentOf(
  steps: readonly Step[],
  live: Step | undefined
): BotGroupTurnProgress['current'] {
  const now = live ?? steps.at(-1)
  if (!now) {
    return null
  }
  // A command's own time; other work counts from when this kind of it began.
  const before = steps.findLastIndex((step) => step.phase !== now.phase)
  return {
    phase: now.phase,
    detail: now.detail || null,
    command: now.command,
    since: now.command ? now.at : (steps[before + 1]?.at ?? now.at),
    commandRunning: live?.command === true
  }
}

/** Why a running turn looks stuck at `now`, with how long; null while it does not. */
export function botGroupTurnStall(
  { current, asking, lastActivityAt }: BotGroupTurnProgress,
  now: number
): { kind: 'quiet' | 'long-command'; ms: number } | null {
  if (asking) {
    return null
  }
  if (current?.commandRunning) {
    const ms = now - current.since
    return ms >= LONG_COMMAND_MS ? { kind: 'long-command', ms } : null
  }
  const ms = now - lastActivityAt
  return ms >= QUIET_MS ? { kind: 'quiet', ms } : null
}
