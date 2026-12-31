import { BotGroupCodeSchema, type BotGroupCode } from '../../../../../shared/bots/bot-group-code'
import type { OrchestrationDbConnection } from '../orchestration-db'

const META_KEY = 'group_code_started_at'

/** One row a group, dropped with the group by whichever build deletes it. */
export class BotGroupCodeStore {
  constructor(private readonly conn: Pick<OrchestrationDbConnection, 'db'>) {
    conn.db
      .exec(`CREATE TABLE IF NOT EXISTS bot_group_code (group_id TEXT PRIMARY KEY, record TEXT NOT NULL);
      CREATE TRIGGER IF NOT EXISTS bot_groups_drop_code AFTER DELETE ON bot_groups
        BEGIN DELETE FROM bot_group_code WHERE group_id = OLD.id; END;`)
  }

  get(groupId: string): BotGroupCode {
    const row = this.conn.db
      .prepare('SELECT record FROM bot_group_code WHERE group_id = ?')
      .get(groupId)
    return row ? BotGroupCodeSchema.parse(JSON.parse(String(row.record))) : {}
  }

  /** For showing it: a row this build can't read shows the project's folder. */
  shown(groupId: string): BotGroupCode {
    try {
      return this.get(groupId)
    } catch {
      return {}
    }
  }

  /** Reads and writes in one step, so two changes at once both hold. A group deleted meanwhile
   *  gets no row. */
  update(groupId: string, change: (code: BotGroupCode) => BotGroupCode): BotGroupCode {
    const next = change(this.get(groupId))
    this.conn.db
      .prepare(
        `INSERT INTO bot_group_code(group_id, record)
         SELECT ?, ? WHERE EXISTS (SELECT 1 FROM bot_groups WHERE id = ?)
         ON CONFLICT(group_id) DO UPDATE SET record = excluded.record`
      )
      .run(groupId, JSON.stringify(next), groupId)
    return next
  }

  /** True once: groups there now are from before copies. */
  claimFirstRun(now: number): boolean {
    const result = this.conn.db
      .prepare('INSERT OR IGNORE INTO bot_group_meta(key, value) VALUES (?, ?)')
      .run(META_KEY, String(now))
    return Number(result.changes) > 0
  }
}
