import { createReadStream } from 'node:fs'
import { readdir, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { ANTIGRAVITY_ACP_HOME } from '../../../shared/agent-session/lifecycle/provider-handles/antigravity-session-origin'
import {
  antigravitySubagentsDirPath,
  antigravityTranscriptPath,
  isSafeAntigravityConversationId
} from '../../antigravity/antigravity-brain-paths'
import { parseTranscriptLine } from '../../antigravity/antigravity-child-transcript-codec'
import type { SessionUsageEvent, SessionUsageReader } from './session-usage-event'

/** The folders Squad's Antigravity chats run in, whichever way they signed in. */
const SQUAD_HOMES = ['antigravity-agy-chat', 'antigravity-chat']

async function folders(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
  return entries.flatMap((entry) => (entry.isDirectory() ? [join(dir, entry.name)] : []))
}

/** The CLI's own folder, Squad's homes, and the folder each Squad chat gets of its own: under
 *  Squad's data folder, or inside a home on another drive. */
async function brainDirs(userDataPath: string): Promise<string[]> {
  const cli = join(homedir(), '.gemini')
  const homes = SQUAD_HOMES.map((folder) => join(userDataPath, folder))
  const slots = await Promise.all(
    [
      join(userDataPath, 'agy-sessions'),
      ...[cli, ...homes].map((home) => join(home, 'sessions'))
    ].map(folders)
  )
  return [
    join(cli, 'antigravity-cli', 'brain'),
    ...homes.map((home) => join(home, ANTIGRAVITY_ACP_HOME, 'brain')),
    ...slots.flat().map((slot) => join(slot, 'brain'))
  ]
}

/** When the transcript was last written; null when there is none. */
async function writtenAt(brainDir: string, id: string): Promise<number | null> {
  if (!isSafeAntigravityConversationId(id)) {
    return null
  }
  return stat(antigravityTranscriptPath(brainDir, id)).then(
    (info) => (info.isFile() ? info.mtimeMs : null),
    () => null
  )
}

/** A chat moved to another folder leaves a shorter copy behind; the last written one is whole. */
async function newestWith(dirs: readonly string[], id: string): Promise<string | null> {
  const times = await Promise.all(dirs.map((dir) => writtenAt(dir, id)))
  let newest: number | null = null
  times.forEach((time, at) => {
    if (time !== null && (newest === null || time > times[newest]!)) {
      newest = at
    }
  })
  return newest === null ? null : dirs[newest]!
}

/** The subagents a conversation started, which keep transcripts of their own. */
async function subagentsOf(brainDir: string, id: string): Promise<string[]> {
  const files = await readdir(antigravitySubagentsDirPath(brainDir, id)).catch(() => [])
  return files.flatMap((name) => (name.endsWith('.json') ? [name.slice(0, -'.json'.length)] : []))
}

async function readTranscript(brainDir: string, id: string): Promise<SessionUsageEvent[]> {
  // A step still running is written again when it ends, so its last row stands.
  const steps = new Map<string, SessionUsageEvent>()
  const input = createReadStream(antigravityTranscriptPath(brainDir, id), { encoding: 'utf-8' })
  for await (const line of createInterface({ input, crlfDelay: Infinity })) {
    const step = parseTranscriptLine(line)
    if (!step?.created_at || (step.input_tokens ?? step.output_tokens) === undefined) {
      continue
    }
    const key = `${id}:${step.step_index ?? steps.size}`
    steps.set(key, {
      thread: id,
      key,
      at: Date.parse(step.created_at),
      model: step.model ?? null,
      freshInputTokens: step.input_tokens ?? 0,
      cacheReadTokens: step.cache_read_tokens ?? 0,
      cacheWriteTokens: null,
      outputTokens: step.output_tokens ?? 0
    })
  }
  return [...steps.values()]
}

export function antigravitySessionUsageReader(userDataPath: string): SessionUsageReader {
  return async (ids) => {
    const dirs = await brainDirs(userDataPath)
    const events = new Map<string, SessionUsageEvent[]>()
    for (const id of ids) {
      const dir = await newestWith(dirs, id)
      if (dir === null) {
        continue
      }
      const own = await readTranscript(dir, id)
      for (const child of await subagentsOf(dir, id)) {
        own.push(
          ...((await writtenAt(dir, child)) !== null ? await readTranscript(dir, child) : [])
        )
      }
      events.set(id, own)
    }
    return events
  }
}
