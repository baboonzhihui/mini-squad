import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { squadManagerChatsSince, SquadManagerHistoryStore } from './squad-manager-history'

let root = ''
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'squad-history-'))
})
afterEach(() => rm(root, { recursive: true, force: true }))

const message = (id: string, role: string, text: string, createdAt: number, more = {}) => ({
  id,
  role,
  text,
  createdAt,
  ...more
})

describe('squad manager history', () => {
  it('keeps every message of an earlier release, without the cards it no longer has', async () => {
    const file = join(root, 'history.json')
    await writeFile(
      file,
      JSON.stringify({
        version: 1,
        messages: [
          message('u1', 'user', '组个队', 1),
          message('a1', 'assistant', '方案', 2, {
            agent: 'claude',
            proposal: { version: 1, proposalId: 'team-1', members: [{ roleId: 'squad-pm' }] }
          }),
          message('a2', 'assistant', '模板', 3, {
            roleAction: { version: 1, actionId: 'role-1', operations: [] }
          })
        ]
      })
    )
    const messages = await new SquadManagerHistoryStore(file).load()
    expect(messages.map(({ id, text }) => [id, text])).toEqual([
      ['u1', '组个队'],
      ['a1', '方案'],
      ['a2', '模板']
    ])
    expect(messages[1].proposal).toBeUndefined()
  })

  it('gives the tidy-up the plain words since its last run, and nothing when the owner said none', async () => {
    const store = new SquadManagerHistoryStore(join(root, 'history.json'))
    const said = (id: string, role: 'user' | 'assistant', text: string, createdAt: number) => ({
      id,
      role,
      text,
      createdAt
    })
    await store.save([
      said('u1', 'user', '旧的', 1),
      said('u2', 'user', '以后都用 Codex', 10),
      { ...said('a2', 'assistant', '好的 ```squad-bot```', 11), displayText: '好的' }
    ])
    expect(await squadManagerChatsSince(5, store)).toEqual([
      {
        title: null,
        lines: [
          { by: 'owner', text: '以后都用 Codex' },
          { by: 'bot', text: '好的' }
        ]
      }
    ])
    expect(await squadManagerChatsSince(11, store)).toEqual([])
  })

  it('keeps what it judged in groups out of the talk, and loses neither when both are saved at once', async () => {
    const file = join(root, 'history.json')
    const judged = (id: string) => ({
      id,
      role: 'assistant' as const,
      text: `「群」${id}`,
      createdAt: 1,
      arbitration: { groupId: 'g1', outcome: 'needs-you' as const }
    })
    const [, earlier] = await Promise.all([
      new SquadManagerHistoryStore(file).append(judged('r1')),
      new SquadManagerHistoryStore(file).fileQuestion('进展如何？'),
      new SquadManagerHistoryStore(file).append(judged('r2'))
    ])
    expect(earlier).toEqual([])
    const store = new SquadManagerHistoryStore(file)
    // A retry of the unanswered question still finds it behind the record saved after it.
    expect(await store.fileQuestion('进展如何？')).toEqual([])
    expect((await store.load()).map(({ text }) => text)).toEqual([
      '「群」r1',
      '进展如何？',
      '「群」r2'
    ])
    expect(await squadManagerChatsSince(0, store)).toEqual([
      { title: null, lines: [{ by: 'owner', text: '进展如何？' }] }
    ])
  })
})
