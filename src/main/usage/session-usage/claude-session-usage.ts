import { basename } from 'node:path'
import { listClaudeTranscriptFiles } from '../../claude-usage/transcript-file-discovery'
import { readClaudeUsageScanFile } from '../../claude-usage/transcript-record-parser'
import type { SessionUsageEvent, SessionUsageReader } from './session-usage-event'

/** `<session>.jsonl`, and its subagents' files in a folder named after it. */
function sessionOfTranscript(filePath: string, ids: ReadonlySet<string>): string | undefined {
  const own = basename(filePath, '.jsonl')
  return ids.has(own) ? own : filePath.split(/[\\/]/).find((segment) => ids.has(segment))
}

export function claudeSessionUsageReader(profileDirs: string[]): SessionUsageReader {
  return async (ids) => {
    const wanted = new Set(ids)
    const events = new Map<string, SessionUsageEvent[]>()
    for (const filePath of await listClaudeTranscriptFiles(profileDirs)) {
      const id = sessionOfTranscript(filePath, wanted)
      if (id === undefined) {
        continue
      }
      const { turns } = await readClaudeUsageScanFile(filePath)
      const own = events.get(id) ?? []
      events.set(id, own)
      for (const turn of turns) {
        own.push({
          thread: basename(filePath, '.jsonl'),
          key: turn.dedupeKey,
          at: Date.parse(turn.timestamp),
          model: turn.model,
          freshInputTokens: turn.inputTokens,
          cacheReadTokens: turn.cacheReadTokens,
          cacheWriteTokens: turn.cacheWriteTokens,
          outputTokens: turn.outputTokens,
          ...(turn.cacheWriteTokens > 0
            ? {
                cacheLifetimeMs:
                  turn.cacheWrite1hTokens < turn.cacheWriteTokens ? 5 * 60_000 : 60 * 60_000
              }
            : {})
        })
      }
    }
    return events
  }
}
