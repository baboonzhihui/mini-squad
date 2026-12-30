import { describe, expect, it } from 'vitest'
import type { BundledSkillPlan } from '../../../../../shared/skills/bundled/bundled-skill-plan'
import { bundledSkillSetupAttentionMessage } from '../../../components/skills/setup/bundled-skill-setup-result-copy'
import {
  getSkillFreshnessDisplayStatus,
  hasSkillCopyNeedingAttention
} from './skill-freshness-display-status'

const HOME = '/home/tester'
const SKILL = 'orca-computer-use'

function makePlan(ops: BundledSkillPlan['skills'][number]['ops']): BundledSkillPlan {
  return {
    scope: 'global',
    homeDirectory: HOME,
    planDigest: '0'.repeat(64),
    skills: [{ name: SKILL, digest: '1'.repeat(64), ops }]
  }
}

describe('other-build skill forwarding presentation', () => {
  it('treats other-build leave ops as up-to-date without attention message', () => {
    const plan = makePlan([
      {
        path: `${HOME}/.agents/skills/${SKILL}`,
        role: 'shared',
        agents: [],
        kind: 'leave',
        reason: 'other-build',
        replaceable: false,
        cleanup: [],
        observed: { kind: 'folder', entries: ['SKILL.md:file'], skillDigest: '2'.repeat(64) }
      },
      {
        path: `${HOME}/.claude/skills/${SKILL}`,
        role: 'agent',
        agents: ['claude'],
        kind: 'keep',
        cleanup: [],
        observed: { kind: 'link', target: `${HOME}/.agents/skills/${SKILL}` }
      },
      {
        path: `${HOME}/.claude/skills/computer-use`,
        role: 'agent',
        agents: ['claude'],
        kind: 'leave',
        reason: 'other-build',
        cleanup: [],
        observed: { kind: 'link', target: `${HOME}/.agents/skills/computer-use` }
      }
    ])

    expect(getSkillFreshnessDisplayStatus(plan, SKILL)).toBe('up-to-date')
    expect(hasSkillCopyNeedingAttention(plan, SKILL)).toBe(false)
    expect(bundledSkillSetupAttentionMessage(plan)).not.toContain('different skill')
  })

  it('still flags an other leave op as needing attention', () => {
    const plan = makePlan([
      {
        path: `${HOME}/.agents/skills/computer-use`,
        role: 'shared',
        agents: [],
        kind: 'leave',
        reason: 'other',
        cleanup: [],
        observed: { kind: 'folder', entries: ['SKILL.md:file'], skillDigest: null }
      }
    ])

    expect(hasSkillCopyNeedingAttention(plan, SKILL)).toBe(true)
    expect(bundledSkillSetupAttentionMessage(plan)).toContain('different skill')
  })
})
