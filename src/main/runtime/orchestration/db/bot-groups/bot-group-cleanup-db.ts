import { BotGroupSchema, type BotGroup } from '../../../../../shared/bots/bot-group-schema'
import { withoutClearedRoster } from '../../../../bots/bot-group-store-tables'
import type { OrchestrationDbConnection } from '../orchestration-db'
import { runBotGroupTransaction } from './bot-group-messages-db'

const CLEANUP_ACTIVITY_MIGRATED_KEY = 'cleanup_activity_migrated_at'

function isValidPositiveTimestamp(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0
}

function readRow(conn: OrchestrationDbConnection, id: string): BotGroup {
  const row = conn.db.prepare('SELECT record FROM bot_groups WHERE id = ?').get(id)
  if (!row) {
    throw new Error('Group not found.')
  }
  return withoutClearedRoster(BotGroupSchema.parse(JSON.parse(String(row.record))))
}

/** Atomically sets `archivedAt` without clobbering other fields. */
export function archiveBotGroupRecord(
  this: OrchestrationDbConnection,
  groupId: string,
  archivedAt: number
): BotGroup {
  if (!isValidPositiveTimestamp(archivedAt)) {
    throw new Error('Invalid archive timestamp.')
  }
  const result = this.db
    .prepare(
      `UPDATE bot_groups SET record = json_set(record, '$.archivedAt', ?)
       WHERE id = ? AND json_valid(record)`
    )
    .run(archivedAt, groupId)
  if (Number(result.changes) === 0) {
    throw new Error('Group not found.')
  }
  return readRow(this, groupId)
}

/** Atomically clears `archivedAt` and restarts cleanup timing at `now`. */
export function restoreBotGroupRecord(
  this: OrchestrationDbConnection,
  groupId: string,
  now: number
): BotGroup {
  if (!isValidPositiveTimestamp(now)) {
    throw new Error('Invalid restore timestamp.')
  }
  const result = this.db
    .prepare(
      `UPDATE bot_groups SET record = json_set(
         record,
         '$.archivedAt', json('null'),
         '$.lastActivityAt', ?,
         '$.archiveTimerResetAt', ?
       ) WHERE id = ? AND json_valid(record)`
    )
    .run(now, now, groupId)
  if (Number(result.changes) === 0) {
    throw new Error('Group not found.')
  }
  return readRow(this, groupId)
}

/** Atomically sets `keepFromCleanup`; turning it off restarts the active or archived timer at `now`. */
export function setBotGroupKeepFromCleanup(
  this: OrchestrationDbConnection,
  groupId: string,
  keep: boolean,
  now: number
): BotGroup {
  if (!isValidPositiveTimestamp(now)) {
    throw new Error('Invalid timestamp.')
  }
  const sql = keep
    ? `UPDATE bot_groups SET record = json_set(record, '$.keepFromCleanup', json('true'))
       WHERE id = ? AND json_valid(record)`
    : `UPDATE bot_groups SET record = CASE
         WHEN json_type(record, '$.archivedAt') IN ('integer', 'real')
           AND json_extract(record, '$.archivedAt') > 0
         THEN json_set(
           record,
           '$.keepFromCleanup', json('false'),
           '$.archiveTimerResetAt', max(coalesce(CASE WHEN json_type(record, '$.archiveTimerResetAt') IN ('integer', 'real') THEN json_extract(record, '$.archiveTimerResetAt') END, 0), ?)
         )
         ELSE json_set(
           record,
           '$.keepFromCleanup', json('false'),
           '$.lastActivityAt', max(coalesce(CASE WHEN json_type(record, '$.lastActivityAt') IN ('integer', 'real') THEN json_extract(record, '$.lastActivityAt') END, 0), ?),
           '$.archiveTimerResetAt', max(coalesce(CASE WHEN json_type(record, '$.archiveTimerResetAt') IN ('integer', 'real') THEN json_extract(record, '$.archiveTimerResetAt') END, 0), ?)
         )
       END
       WHERE id = ? AND json_valid(record)`
  const result = keep
    ? this.db.prepare(sql).run(groupId)
    : this.db.prepare(sql).run(now, now, now, groupId)
  if (Number(result.changes) === 0) {
    throw new Error('Group not found.')
  }
  return readRow(this, groupId)
}

/** Monotonically advances `lastActivityAt` without overwriting concurrent group edits. */
export function recordBotGroupActivity(
  this: OrchestrationDbConnection,
  groupId: string,
  at: number
): boolean {
  if (!isValidPositiveTimestamp(at)) {
    return false
  }
  const result = this.db
    .prepare(
      `UPDATE bot_groups SET record = json_set(record, '$.lastActivityAt', ?)
       WHERE id = ? AND json_valid(record)
         AND (coalesce(json_type(record, '$.lastActivityAt'), '') NOT IN ('integer', 'real')
              OR json_extract(record, '$.lastActivityAt') < ?)`
    )
    .run(at, groupId, at)
  return Number(result.changes) > 0
}

/** One-time upgrade migration: seeds pre-existing groups to count from `now`, then records a marker so
 *  later unreadable/missing timestamps stay unknown and protected by the cleanup policy. */
export function migrateBotGroupCleanupActivityTimers(
  this: OrchestrationDbConnection,
  now: number
): boolean {
  if (!isValidPositiveTimestamp(now)) {
    return false
  }
  let migrated = false
  runBotGroupTransaction.call(this, () => {
    const done = this.db
      .prepare('SELECT value FROM bot_group_meta WHERE key = ?')
      .get(CLEANUP_ACTIVITY_MIGRATED_KEY)
    if (done) {
      return
    }
    this.db
      .prepare(
        `UPDATE bot_groups SET record = json_set(
           record,
           '$.lastActivityAt',
           CASE
             WHEN json_type(record, '$.lastActivityAt') IN ('integer', 'real')
               AND json_extract(record, '$.lastActivityAt') > 0
             THEN json_extract(record, '$.lastActivityAt')
             ELSE ?
           END,
           '$.archiveTimerResetAt',
           max(coalesce(CASE WHEN json_type(record, '$.archiveTimerResetAt') IN ('integer', 'real') THEN json_extract(record, '$.archiveTimerResetAt') END, 0), ?)
         )
         WHERE json_valid(record)`
      )
      .run(now, now)
    this.db
      .prepare('INSERT INTO bot_group_meta(key, value) VALUES (?, ?)')
      .run(CLEANUP_ACTIVITY_MIGRATED_KEY, String(now))
    migrated = true
  })
  return migrated
}

export const botGroupCleanupDbMethods = {
  archiveBotGroupRecord,
  restoreBotGroupRecord,
  setBotGroupKeepFromCleanup,
  recordBotGroupActivity,
  migrateBotGroupCleanupActivityTimers
}
