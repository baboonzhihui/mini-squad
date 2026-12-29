import { expect, it } from 'vitest'
import { currentAgentVersion, withoutSupersededAgents } from './superseded-agents'

const offered = (agents: string[], usable: string[], kept?: string) =>
  withoutSupersededAgents(
    agents,
    (agent) => agent,
    (agent) => usable.includes(agent),
    kept
  )

it('hides OpenCode only where OpenCode 2 runs, and never from a bot that is on it', () => {
  const all = ['codex', 'opencode2', 'opencode']
  expect(offered(all, all)).toEqual(['codex', 'opencode2'])
  expect(offered(all, all, 'opencode')).toEqual(all)
  expect(offered(all, ['codex', 'opencode'])).toEqual(all)
  expect(currentAgentVersion('opencode', ['opencode2'])).toBe('opencode2')
  expect(currentAgentVersion('opencode', ['opencode'])).toBe('opencode')
})
