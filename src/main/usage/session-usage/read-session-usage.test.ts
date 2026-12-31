import { mkdirSync, mkdtempSync, rmSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { afterAll, beforeAll, expect, it, vi } from 'vitest'
import { addSessionTokens, sessionCallTokens } from '../../../shared/agent-usage/session-usage'
import Database from '../../sqlite/sync-database'

const home = mkdtempSync(join(tmpdir(), 'session-usage-'))
const DAY = '2026-03-02'
const since = Date.parse(`${DAY}T00:00:00Z`)
const until = Date.parse('2026-03-03T00:00:00Z')

function writeLines(path: string, lines: readonly unknown[]): void {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, lines.map((line) => `${JSON.stringify(line)}\n`).join(''))
}

const claude = (
  id: string,
  at: string,
  input: number,
  read: number,
  write: number,
  out: number
) => ({
  type: 'assistant',
  sessionId: 'written-by-claude',
  timestamp: at,
  requestId: `req-${id}`,
  message: {
    id,
    model: 'claude-opus-5-5',
    usage: {
      input_tokens: input,
      cache_read_input_tokens: read,
      cache_creation_input_tokens: write,
      output_tokens: out
    }
  }
})

const codexMeta = (id: string, parent?: string) => ({
  timestamp: `${DAY}T08:00:00Z`,
  type: 'session_meta',
  payload: {
    id,
    cwd: home,
    ...(parent
      ? { source: { subagent: { thread_spawn: { parent_thread_id: parent, depth: 1 } } } }
      : {})
  }
})
const codexTurn = (turn: string) => ({
  timestamp: `${DAY}T08:00:01Z`,
  type: 'turn_context',
  payload: { turn_id: turn, model: 'gpt-5.4' }
})
const codexCount = (at: string, last: readonly number[], total: readonly number[]) => {
  const usage = ([input, cached, output]: readonly number[]) => ({
    input_tokens: input,
    cached_input_tokens: cached,
    output_tokens: output,
    total_tokens: input! + output!
  })
  return {
    timestamp: at,
    type: 'event_msg',
    payload: {
      type: 'token_count',
      info: { last_token_usage: usage(last), total_token_usage: usage(total) }
    }
  }
}

const THREAD = '11111111-1111-4111-8111-111111111111'
const HELPER = '22222222-2222-4222-8222-222222222222'

beforeAll(() => {
  vi.stubEnv('HOME', home)
  vi.stubEnv('USERPROFILE', home)
  vi.stubEnv('ORCA_USER_DATA_PATH', join(home, 'data'))
  vi.stubEnv('XDG_DATA_HOME', '')
  vi.stubEnv('OPENCODE_DB', '')

  const projects = join(home, '.claude', 'projects', 'shop')
  writeLines(join(projects, 'chat-a.jsonl'), [
    claude('before', '2026-03-01T10:00:00Z', 900, 900, 900, 900),
    // The same response, streamed in two rows: the fuller one counts, once.
    claude('one', `${DAY}T10:00:00Z`, 10, 1_000, 200, 5),
    claude('one', `${DAY}T10:00:01Z`, 10, 1_000, 200, 50)
  ])
  writeLines(join(projects, 'chat-a', 'subagents', 'agent-x.jsonl'), [
    claude('helper', `${DAY}T10:01:00Z`, 1, 0, 0, 2)
  ])
  // A fork starts with a copy of what came before it.
  writeLines(join(projects, 'chat-b.jsonl'), [
    claude('one', `${DAY}T10:00:01Z`, 10, 1_000, 200, 50),
    claude('two', `${DAY}T11:00:00Z`, 20, 1_300, 0, 7)
  ])

  const rollouts = join(home, '.codex', 'sessions', '2026', '03', '02')
  writeLines(join(rollouts, `rollout-2026-03-02T08-00-00-${THREAD}.jsonl`), [
    codexMeta(THREAD),
    codexTurn('t1'),
    codexCount(`${DAY}T08:00:02Z`, [100, 80, 9], [100, 80, 9]),
    codexCount(`${DAY}T08:00:03Z`, [300, 200, 11], [400, 280, 20])
  ])
  writeLines(join(rollouts, `rollout-2026-03-02T08-05-00-${HELPER}.jsonl`), [
    codexMeta(HELPER, THREAD),
    codexTurn('t2'),
    codexCount(`${DAY}T08:05:02Z`, [50, 0, 3], [50, 0, 3])
  ])

  const openCode = join(home, '.local', 'share', 'opencode')
  mkdirSync(openCode, { recursive: true })
  const db = new Database(join(openCode, 'opencode.db'))
  db.exec(`CREATE TABLE session (id TEXT PRIMARY KEY, parent_id TEXT);
    CREATE TABLE message (id TEXT PRIMARY KEY, session_id TEXT, time_created INTEGER,
      time_updated INTEGER, data TEXT);
    INSERT INTO session VALUES ('ses_a', NULL), ('ses_child', 'ses_a'), ('ses_other', NULL);`)
  const message = (id: string, session: string, tokens: object) =>
    db
      .prepare('INSERT INTO message VALUES (?, ?, ?, ?, ?)')
      .run(
        id,
        session,
        since + 1_000,
        since + 2_000,
        JSON.stringify({ role: 'assistant', providerID: 'zen', modelID: 'pickle', tokens })
      )
  message('m1', 'ses_a', { input: 7, output: 3, reasoning: 4, cache: { read: 90, write: 3 } })
  message('m2', 'ses_child', { input: 1, output: 1, reasoning: 0, cache: { read: 0, write: 0 } })
  message('m3', 'ses_other', {
    input: 999,
    output: 999,
    reasoning: 0,
    cache: { read: 0, write: 0 }
  })
  db.prepare("INSERT INTO message VALUES ('u1', 'ses_a', 1, 1, 'not json')").run()
  db.close()

  const step = (index: number, more: object) => ({
    step_index: index,
    type: 'PLANNER_RESPONSE',
    created_at: `${DAY}T12:00:00Z`,
    model: 'gemini-3.5',
    ...more
  })
  // Squad gives each of its chats a folder; a moved chat leaves an older, shorter copy behind.
  const slot = (name: string) =>
    join(home, 'data', 'agy-sessions', name, 'brain/agy-2/.system_generated/logs/transcript.jsonl')
  writeLines(slot('old'), [step(0, { input_tokens: 1, output_tokens: 1 })])
  writeLines(slot('new'), [
    step(0, { input_tokens: 1, output_tokens: 1 }),
    step(1, { input_tokens: 2, cache_read_tokens: 30, output_tokens: 4 })
  ])
  utimesSync(slot('old'), new Date(since), new Date(since))
  writeLines(
    join(home, '.gemini/antigravity-cli/brain/agy-1/.system_generated/logs/transcript.jsonl'),
    [
      { step_index: 0, type: 'USER_INPUT', created_at: `${DAY}T12:00:00Z` },
      step(1, { status: 'RUNNING', input_tokens: 5, cache_read_tokens: 40, output_tokens: 1 }),
      step(1, { status: 'DONE', input_tokens: 5, cache_read_tokens: 40, output_tokens: 6 })
    ]
  )
})
afterAll(() => {
  vi.unstubAllEnvs()
  rmSync(home, { recursive: true, force: true })
})

it('counts each request once, in one meaning for every engine, inside the window', async () => {
  const { readSessionUsage } = await import('./read-session-usage')
  const results = await readSessionUsage(
    {
      sources: [
        { agent: 'claude', nativeId: 'chat-a' },
        { agent: 'claude', nativeId: 'chat-b' },
        { agent: 'codex', nativeId: THREAD },
        { agent: 'opencode', nativeId: 'ses_a' },
        { agent: 'antigravity', nativeId: 'agy-1' },
        { agent: 'antigravity', nativeId: 'agy-2' },
        { agent: 'antigravity', nativeId: '../../..' },
        { agent: 'claude', nativeId: 'never-here' },
        { agent: 'cursor', nativeId: 'any' }
      ],
      since,
      until
    },
    { claudeProfileDirs: [], openCodeAccountDataDirs: [], userDataPath: join(home, 'data') }
  )
  const sums = results.map((result) =>
    'gap' in result
      ? result
      : {
          rows: [...Map.groupBy(result.calls, ({ model }) => model)].map(([model, calls]) => ({
            model,
            ...calls.map(sessionCallTokens).reduce(addSessionTokens)
          }))
        }
  )
  const row = (
    model: string,
    calls: number,
    freshInputTokens: number,
    cacheReadTokens: number,
    cacheWriteTokens: number | null,
    outputTokens: number
  ) => ({
    rows: [{ model, calls, freshInputTokens, cacheReadTokens, cacheWriteTokens, outputTokens }]
  })
  expect(sums).toEqual([
    row('claude-opus-5-5', 2, 11, 1_000, 200, 52),
    row('claude-opus-5-5', 1, 20, 1_300, 0, 7),
    row('gpt-5.4', 3, 170, 280, null, 23),
    row('zen/pickle', 2, 8, 90, 3, 8),
    row('gemini-3.5', 1, 5, 40, null, 6),
    row('gemini-3.5', 2, 3, 30, null, 5),
    { gap: 'not-found' },
    { gap: 'not-found' },
    { gap: 'unsupported' }
  ])
})
