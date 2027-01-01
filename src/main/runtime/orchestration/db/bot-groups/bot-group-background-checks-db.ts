import { z } from 'zod'
import { lazyZodSchema } from '../../../../../shared/schema/lazy-zod-schema'
import type { OrchestrationDb } from '../orchestration-db'

const CheckBase = lazyZodSchema(() =>
  z.object({
    groupId: z.string(),
    sessionId: z.string(),
    operationId: z.string(),
    turnItemId: z.string(),
    startedAt: z.number(),
    readyAt: z.number().optional()
  })
)
const CheckSchema = lazyZodSchema(() => CheckBase.extend({ taskId: z.string() }))
const StoredChecks = lazyZodSchema(() =>
  z.union([
    z.array(CheckSchema),
    CheckBase.extend({ tasks: z.array(z.string()) }).transform(({ tasks, ...check }) =>
      tasks.map((taskId) => ({ ...check, taskId }))
    )
  ])
)

export type BotGroupBackgroundCheck = z.infer<typeof CheckSchema>

export class BotGroupBackgroundCheckStore {
  constructor(private readonly db: OrchestrationDb['db']) {
    db.exec(`CREATE TABLE IF NOT EXISTS bot_group_background_checks (
      session_id TEXT PRIMARY KEY, group_id TEXT NOT NULL, record TEXT NOT NULL
    );
    CREATE TRIGGER IF NOT EXISTS bot_groups_drop_background_checks AFTER DELETE ON bot_groups
      BEGIN DELETE FROM bot_group_background_checks WHERE group_id = OLD.id; END;`)
  }

  list(): BotGroupBackgroundCheck[] {
    return this.db
      .prepare('SELECT record FROM bot_group_background_checks')
      .all()
      .flatMap(({ record }) => StoredChecks.parse(JSON.parse(String(record))))
  }

  session(sessionId: string): BotGroupBackgroundCheck[] {
    const row = this.db
      .prepare('SELECT record FROM bot_group_background_checks WHERE session_id = ?')
      .get(sessionId)
    return row ? StoredChecks.parse(JSON.parse(String(row.record))) : []
  }

  put(check: BotGroupBackgroundCheck): void {
    const checks = this.session(check.sessionId).filter(({ taskId }) => taskId !== check.taskId)
    this.save(check.sessionId, check.groupId, [...checks, check])
  }

  private save(sessionId: string, groupId: string, checks: BotGroupBackgroundCheck[]): void {
    this.db
      .prepare(`INSERT INTO bot_group_background_checks(session_id, group_id, record)
        VALUES (?, ?, ?) ON CONFLICT(session_id) DO UPDATE SET record = excluded.record`)
      .run(sessionId, groupId, JSON.stringify(checks))
  }

  remove(check: BotGroupBackgroundCheck): void {
    const { sessionId, groupId } = check
    const checks = this.session(sessionId).filter(({ taskId }) => taskId !== check.taskId)
    if (checks.length > 0) {
      this.save(sessionId, groupId, checks)
      return
    }
    this.db.prepare('DELETE FROM bot_group_background_checks WHERE session_id = ?').run(sessionId)
  }
}
