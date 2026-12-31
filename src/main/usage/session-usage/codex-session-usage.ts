import { createReadStream } from 'node:fs'
import { basename } from 'node:path'
import { createInterface } from 'node:readline'
import { readCodexNonUserOrigin } from '../../ai-vault/scanners/codex/session-scanner-codex-non-user-origin'
import { asRecord } from '../../ai-vault/parsing/session-record-fields'
import {
  parseCodexUsageRecord,
  type CodexUsageParseContext
} from '../../codex-usage/codex-usage-record-parser'
import { listCodexSessionFiles } from '../../codex-usage/codex-session-file-discovery'
import type { SessionUsageEvent, SessionUsageReader } from './session-usage-event'

type Rollout = { path: string; name: string; threadId: string }

const ROLLOUT = /^rollout-.+-([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/i
/** Header reads at once: many small files, each only its first line. */
const HEADER_BATCH = 16

/** The thread that spawned this one. Its first line never changes, so it is read once. */
const parents = new Map<string, string | null>()

async function parentThread({ path }: Rollout): Promise<string | null> {
  const known = parents.get(path)
  if (known !== undefined) {
    return known
  }
  const input = createReadStream(path, { encoding: 'utf-8' })
  try {
    for await (const line of createInterface({ input, crlfDelay: Infinity })) {
      const header = asRecord(JSON.parse(line))
      const payload = header?.type === 'session_meta' ? asRecord(header.payload) : null
      const parent = payload && readCodexNonUserOrigin(payload)?.parentage?.parentThreadId
      parents.set(path, parent ?? null)
      return parent ?? null
    }
  } catch {
    // A rollout still being started, or no rollout at all, names no parent yet.
  } finally {
    input.destroy()
  }
  return null
}

async function readRollout({ path, threadId }: Rollout): Promise<SessionUsageEvent[]> {
  const context: CodexUsageParseContext = {
    sessionId: threadId,
    sessionCwd: null,
    currentCwd: null,
    currentModel: null,
    previousTotals: null
  }
  const events: SessionUsageEvent[] = []
  const input = createReadStream(path, { encoding: 'utf-8' })
  for await (const line of createInterface({ input, crlfDelay: Infinity })) {
    const parsed = parseCodexUsageRecord(line, context)
    if (parsed) {
      // Codex counts cache hits inside input, and never says what it wrote to the cache.
      events.push({
        thread: threadId,
        key: parsed.eventKey,
        at: Date.parse(parsed.timestamp),
        model: parsed.model,
        freshInputTokens: parsed.inputTokens - parsed.cachedInputTokens,
        cacheReadTokens: parsed.cachedInputTokens,
        cacheWriteTokens: null,
        outputTokens: parsed.outputTokens
      })
    }
  }
  return events
}

/** Each wanted thread's rollouts, and those of the subagents it spawned, which log on their own. */
async function rolloutsOf(ids: ReadonlySet<string>): Promise<Map<string, Rollout[]>> {
  const all = (await listCodexSessionFiles()).flatMap((path): Rollout[] => {
    const name = basename(path, '.jsonl')
    const threadId = ROLLOUT.exec(name)?.[1]
    return threadId ? [{ path, name, threadId }] : []
  })
  const found = new Map<string, Rollout[]>()
  const owner = new Map([...ids].map((id) => [id, id]))
  const add = (id: string, rollout: Rollout): void => {
    found.set(id, [...(found.get(id) ?? []), rollout])
  }
  const roots = all.filter((rollout) => ids.has(rollout.threadId))
  roots.forEach((rollout) => add(rollout.threadId, rollout))
  if (roots.length === 0) {
    return found
  }
  // Names start with their time, and a subagent never starts before its parent.
  const first = roots.reduce((least, { name }) => (name < least ? name : least), roots[0]!.name)
  const later = all.filter(({ threadId, name }) => !ids.has(threadId) && name >= first)
  const spawned: { rollout: Rollout; parent: string }[] = []
  for (let index = 0; index < later.length; index += HEADER_BATCH) {
    const batch = later.slice(index, index + HEADER_BATCH)
    const heads = await Promise.all(batch.map(parentThread))
    batch.forEach((rollout, at) => {
      const parent = heads[at]
      if (parent) {
        spawned.push({ rollout, parent })
      }
    })
  }
  spawned.sort((left, right) => (left.rollout.name < right.rollout.name ? -1 : 1))
  for (const { rollout, parent } of spawned) {
    const id = owner.get(parent)
    if (id !== undefined) {
      owner.set(rollout.threadId, id)
      add(id, rollout)
    }
  }
  return found
}

export const readCodexSessionUsage: SessionUsageReader = async (ids) => {
  const events = new Map<string, SessionUsageEvent[]>()
  for (const [id, rollouts] of await rolloutsOf(new Set(ids))) {
    const own: SessionUsageEvent[] = []
    for (const rollout of rollouts) {
      for (const event of await readRollout(rollout)) {
        own.push(event)
      }
    }
    events.set(id, own)
  }
  return events
}
