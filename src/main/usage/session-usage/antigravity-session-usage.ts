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

/** Its own folder, and the ones Squad's chats on an API key run in, under Squad's data folder. */
export function antigravityBrainDirs(userDataPath: string): string[] {
  return [
    join(homedir(), '.gemini', 'antigravity-cli', 'brain'),
    ...['antigravity-agy-chat', 'antigravity-chat'].map((folder) =>
      join(userDataPath, folder, ANTIGRAVITY_ACP_HOME, 'brain')
    )
  ]
}

async function isTranscript(brainDir: string, id: string): Promise<boolean> {
  return (
    isSafeAntigravityConversationId(id) &&
    (await stat(antigravityTranscriptPath(brainDir, id)).then(
      (info) => info.isFile(),
      () => false
    ))
  )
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

export function antigravitySessionUsageReader(brainDirs: readonly string[]): SessionUsageReader {
  return async (ids) => {
    const events = new Map<string, SessionUsageEvent[]>()
    for (const id of ids) {
      for (const dir of brainDirs) {
        if (!(await isTranscript(dir, id))) {
          continue
        }
        const own = await readTranscript(dir, id)
        for (const child of await subagentsOf(dir, id)) {
          own.push(...((await isTranscript(dir, child)) ? await readTranscript(dir, child) : []))
        }
        events.set(id, own)
        break
      }
    }
    return events
  }
}
