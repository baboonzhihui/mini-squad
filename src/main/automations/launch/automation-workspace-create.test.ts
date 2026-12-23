import { describe, expect, it } from 'vitest'
import { buildHeadlessAutomationWorkspaceName } from './automation-workspace-create'

describe('buildHeadlessAutomationWorkspaceName', () => {
  const at = Date.UTC(2026, 0, 2, 3, 4)

  it('folds accented letters in the run title', () => {
    expect(buildHeadlessAutomationWorkspaceName('Café Łódź report', at, 'run-a1b2c3')).toBe(
      'auto-cafe-lodz-report-20260102T0304-a1b2c3'
    )
  })

  it('keeps same-minute runs with non-Latin titles distinct', () => {
    expect(buildHeadlessAutomationWorkspaceName('日报', at, 'run-000001')).toBe(
      'auto-run-20260102T0304-000001'
    )
    expect(buildHeadlessAutomationWorkspaceName('周报', at, 'run-000002')).toBe(
      'auto-run-20260102T0304-000002'
    )
  })
})
