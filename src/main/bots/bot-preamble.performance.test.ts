import { describe, expect, it } from 'vitest'
import { BOT_AGENTS } from '../../shared/bot-types'
import { botRulesBlock, botRulesSections } from './bot-preamble'
import { withTeamSharingOn } from './team-share/team-sharing-switch.test-fixture'

describe.each([false, true])('fixed instructions with team sharing %s', (sharing) => {
  if (sharing) {
    withTeamSharingOn()
  }

  it.each(BOT_AGENTS)('keeps %s within 11,000 characters', (agent) => {
    expect(botRulesBlock(agent).length).toBeLessThanOrEqual(11_000)
  })
})

// #56222: launched sessions must share the rendered rules for each provider.
it.each([100, 1_000])(
  'shares one frozen rules object per provider across %i sessions',
  (sessions) => {
    const rules = new Set<ReturnType<typeof botRulesSections>>()
    for (let index = 0; index < sessions; index++) {
      const agent = BOT_AGENTS[index % BOT_AGENTS.length]!
      const sections = botRulesSections(agent)
      expect(Object.isFrozen(sections)).toBe(true)
      expect(botRulesBlock(agent)).toBe(sections.block)
      rules.add(sections)
    }

    expect(rules.size).toBe(BOT_AGENTS.length)
  }
)
