import { z } from 'zod'
import type { OrchestrationDb } from '../orchestration-db'

const CheckSchema = z.object({
  groupId: z.string(),
  sessionId: z.string(),
  operationId: z.string(),
  turnItemId: z.string(),
  tasks: z.array(z.string()),
  startedAt: z.number(),
  readyAt: z.number().optional()
})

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
      .map(({ record }) => CheckSchema.parse(JSON.parse(String(record))))
  }

  put(check: BotGroupBackgroundCheck): void {
    this.db
      .prepare(`INSERT INTO bot_group_background_checks(session_id, group_id, record)
        VALUES (?, ?, ?) ON CONFLICT(session_id) DO UPDATE SET record = excluded.record`)
      .run(check.sessionId, check.groupId, JSON.stringify(check))
  }

  remove(sessionId: string): void {
    this.db.prepare('DELETE FROM bot_group_background_checks WHERE session_id = ?').run(sessionId)
  }
}
