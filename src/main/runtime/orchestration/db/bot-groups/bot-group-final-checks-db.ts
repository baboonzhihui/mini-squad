import { z } from 'zod'
import { lazyZodSchema } from '../../../../../shared/schema/lazy-zod-schema'
import type { OrchestrationDb } from '../orchestration-db'

export const FinalCheckResultSchema = lazyZodSchema(() => z.enum(['passed', 'failed', 'skipped']))
const CheckSchema = lazyZodSchema(() =>
  z.object({
    repoPath: z.string(),
    target: z.string(),
    groupId: z.string(),
    head: z.string(),
    state: z.enum(['waiting', 'assigned', ...FinalCheckResultSchema.options])
  })
)

export type GroupFinalCheck = z.infer<typeof CheckSchema>
export type GroupFinalCheckResult = z.infer<typeof FinalCheckResultSchema>

export const groupFinalCheckKey = (repoPath: string, target: string): string =>
  JSON.stringify([repoPath, target])

export class GroupFinalCheckStore {
  constructor(private readonly db: OrchestrationDb['db']) {
    db.exec(`CREATE TABLE IF NOT EXISTS bot_group_final_checks (
      branch TEXT PRIMARY KEY, state TEXT NOT NULL, record TEXT NOT NULL
    )`)
  }

  get(repoPath: string, target: string): GroupFinalCheck | null {
    const row = this.db
      .prepare('SELECT record FROM bot_group_final_checks WHERE branch = ?')
      .get(groupFinalCheckKey(repoPath, target))
    return row ? CheckSchema.parse(JSON.parse(String(row.record))) : null
  }

  outstanding(): GroupFinalCheck[] {
    return this.db
      .prepare("SELECT record FROM bot_group_final_checks WHERE state IN ('waiting', 'assigned')")
      .all()
      .map(({ record }) => CheckSchema.parse(JSON.parse(String(record))))
  }

  remove(repoPath: string, target: string): void {
    this.db
      .prepare('DELETE FROM bot_group_final_checks WHERE branch = ?')
      .run(groupFinalCheckKey(repoPath, target))
  }

  put(check: GroupFinalCheck): void {
    this.db
      .prepare(`INSERT INTO bot_group_final_checks(branch, state, record) VALUES (?, ?, ?)
      ON CONFLICT(branch) DO UPDATE SET state = excluded.state, record = excluded.record`)
      .run(groupFinalCheckKey(check.repoPath, check.target), check.state, JSON.stringify(check))
  }
}
