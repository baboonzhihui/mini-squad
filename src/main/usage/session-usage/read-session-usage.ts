import type {
  SessionUsageRequest,
  SessionUsageResponse
} from '../../../shared/agent-usage/session-usage'
import { antigravitySessionUsageReader } from './antigravity-session-usage'
import { claudeSessionUsageReader } from './claude-session-usage'
import { readCodexSessionUsage } from './codex-session-usage'
import { openCodeSessionUsageReader } from './opencode-session-usage'
import { sessionUsageCalls, type SessionUsageReader } from './session-usage-event'

/** Where this computer's engines keep their records, beyond their default folders. */
export type SessionUsageRoots = {
  claudeProfileDirs: string[]
  openCodeAccountDataDirs: string[]
  /** Squad's own data folder, which holds its chats' records. */
  userDataPath: string
}

export async function readSessionUsage(
  { sources, since, until }: SessionUsageRequest,
  roots: SessionUsageRoots
): Promise<SessionUsageResponse> {
  const openCode = openCodeSessionUsageReader(roots.openCodeAccountDataDirs)
  const readers: Record<string, SessionUsageReader> = {
    claude: claudeSessionUsageReader(roots.claudeProfileDirs),
    codex: readCodexSessionUsage,
    opencode: openCode,
    opencode2: openCode,
    antigravity: antigravitySessionUsageReader(roots.userDataPath)
  }
  const results: SessionUsageResponse = sources.map(() => ({ gap: 'unsupported' }))
  for (const agent of new Set(sources.map((source) => source.agent))) {
    const read = Object.hasOwn(readers, agent) ? readers[agent] : undefined
    const at = sources.flatMap((source, index) => (source.agent === agent ? [index] : []))
    if (!read) {
      continue
    }
    const ids = at.map((index) => sources[index]!.nativeId)
    try {
      const calls = sessionUsageCalls(ids, await read(ids), { since, until })
      at.forEach((index, order) => (results[index] = calls[order]!))
    } catch (error) {
      // One engine's unreadable store leaves the others' numbers standing.
      console.warn(`[session-usage] could not read ${agent}:`, error)
      at.forEach((index) => (results[index] = { gap: 'unreadable' }))
    }
  }
  return results
}
