import { describe, expect, it } from 'vitest'
import { botGroupBoundProjectId } from './bot-group-project'

const members = [{ botId: 'b1', sessionId: 's1' }]

describe('botGroupBoundProjectId', () => {
  it('uses the explicit project binding first', () => {
    expect(
      botGroupBoundProjectId({ projectId: 'proj-explicit', members }, [
        { id: 'b1', projectId: 'proj-inferred' }
      ])
    ).toBe('proj-explicit')
  })

  it('infers an old room project when all bound members share one, and drops conflicting ones', () => {
    expect(botGroupBoundProjectId({ members }, [{ id: 'b1', projectId: 'proj-a' }])).toBe('proj-a')
    expect(botGroupBoundProjectId({ members }, [{ id: 'b1' }])).toBeUndefined()
    expect(
      botGroupBoundProjectId({ members: [...members, { botId: 'b2', sessionId: 's2' }] }, [
        { id: 'b1', projectId: 'proj-a' },
        { id: 'b2', projectId: 'proj-b' }
      ])
    ).toBeUndefined()
  })
})
