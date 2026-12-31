import { startOfLocalDay } from '../automations/scheduling/automation-cron-occurrence'

/** Which day `at` was, on the viewer's wall clock, for "yesterday 4:12 PM". */
export function localDayOf(at: number, now: number): 'today' | 'yesterday' | 'earlier' {
  const day = startOfLocalDay(at)
  const today = startOfLocalDay(now)
  return day === today ? 'today' : day === startOfLocalDay(today - 1) ? 'yesterday' : 'earlier'
}
