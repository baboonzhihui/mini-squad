import Database from '../../sqlite/sync-database'
import {
  compareOpenCodeClaimPriority,
  listOpenCodeDatabases,
  listOpenCodeDatabasesInDirectory
} from '../../opencode-usage/opencode-database-discovery'
import { parseOpenCodeUsageRow } from '../../opencode-usage/opencode-usage-row-parsing'
import type { OpenCodeUsageRow } from '../../opencode-usage/opencode-usage-row-queries'
import { columnExists, tableExists } from '../../opencode-usage/schema-helpers'
import type { SessionUsageEvent, SessionUsageReader } from './session-usage-event'

type MessageRow = OpenCodeUsageRow & { root: string }

/** SQLite's default cap on bound values is far above this. */
const IDS_PER_QUERY = 400

/** OpenCode 2 keeps each session's messages in `session_message`, older releases in `message`. */
const MESSAGE_TABLES = ['session_message', 'message'] as const

/** The sessions and the subagent sessions under them, each with the one asked about. */
function treeQuery(db: Database.Database, ids: readonly string[]): string {
  const tables = ['session_v2', 'session'].filter((table) => tableExists(db, table))
  const roots = ids.map(() => '(?)').join(', ')
  const children = tables
    .filter((table) => columnExists(db, table, 'parent_id'))
    .map((table) => `SELECT id, parent_id FROM ${table} WHERE parent_id IS NOT NULL`)
  return `WITH RECURSIVE
    wanted(id) AS (VALUES ${roots}),
    child(id, parent_id) AS (${children.join(' UNION ') || 'SELECT NULL, NULL WHERE 0'}),
    known(id) AS (${tables.map((table) => `SELECT id FROM ${table}`).join(' UNION ')}),
    tree(id, root) AS (
      SELECT id, id FROM wanted WHERE id IN (SELECT id FROM known)
      UNION SELECT child.id, tree.root FROM child JOIN tree ON child.parent_id = tree.id
    )`
}

function readDatabase(
  db: Database.Database,
  ids: readonly string[],
  events: Map<string, SessionUsageEvent[]>
): void {
  if (!tableExists(db, 'session') && !tableExists(db, 'session_v2')) {
    return
  }
  const tree = treeQuery(db, ids)
  // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: The SELECT names both columns.
  const sessions = db.prepare(`${tree} SELECT id, root FROM tree`).all(...ids) as {
    id: string
    root: string
  }[]
  for (const { root } of sessions) {
    events.set(root, events.get(root) ?? [])
  }
  // A migrated session's messages can be in both tables; the newer one has them all.
  const read = new Set<string>()
  for (const table of MESSAGE_TABLES.filter((name) => tableExists(db, name))) {
    // oxlint-disable-next-line typescript/consistent-type-assertions -- SAFETY: The SELECT aliases match OpenCodeUsageRow, with the root beside them.
    const rows = db
      .prepare(
        `${tree} SELECT m.id, m.session_id, m.time_created, m.time_updated, m.data, tree.root,
                NULL AS directory, NULL AS title, NULL AS worktree, NULL AS session_model
         FROM ${table} m JOIN tree ON tree.id = m.session_id
         WHERE CASE WHEN json_valid(m.data) THEN json_extract(m.data, '$.tokens') END IS NOT NULL
         ORDER BY m.time_created, m.id`
      )
      .all(...ids) as MessageRow[]
    const here = new Set<string>()
    for (const row of rows) {
      const parsed = read.has(row.session_id) ? null : parseOpenCodeUsageRow(row)
      if (!parsed) {
        continue
      }
      here.add(row.session_id)
      const written = parsed.cacheWriteInputTokens ?? 0
      events.get(row.root)?.push({
        thread: row.session_id,
        key: row.id,
        at: Date.parse(parsed.timestamp),
        model: parsed.model,
        freshInputTokens: parsed.inputTokens - parsed.cachedInputTokens,
        cacheReadTokens: parsed.cachedInputTokens - written,
        cacheWriteTokens: written,
        // OpenCode counts reasoning apart from output; the other engines count it inside.
        outputTokens: parsed.outputTokens + parsed.reasoningOutputTokens
      })
    }
    here.forEach((id) => read.add(id))
  }
}

export function openCodeSessionUsageReader(accountDataDirs: readonly string[]): SessionUsageReader {
  return async (ids) => {
    const listed = await Promise.all([
      listOpenCodeDatabases(),
      ...accountDataDirs.map((dir) => listOpenCodeDatabasesInDirectory(dir))
    ])
    const events = new Map<string, SessionUsageEvent[]>()
    // Backups beside the live database repeat its sessions; the first to hold one answers for it.
    for (const path of [...new Set(listed.flat())].sort(compareOpenCodeClaimPriority)) {
      const db = new Database(path, { readonly: true, fileMustExist: true })
      try {
        db.pragma('query_only = ON')
        const left = ids.filter((id) => !events.has(id))
        for (let index = 0; index < left.length; index += IDS_PER_QUERY) {
          readDatabase(db, left.slice(index, index + IDS_PER_QUERY), events)
        }
      } finally {
        db.close()
      }
    }
    return events
  }
}
