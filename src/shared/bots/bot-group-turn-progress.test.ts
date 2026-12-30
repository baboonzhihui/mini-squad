import { describe, expect, it } from 'vitest'
import type {
  AgentJournalItemBody,
  AgentJournalRenderItem
} from '../agent-session/journal/agent-session-journal-types'
import { botGroupTurnProgress, botGroupTurnStall, botToolStep } from './bot-group-turn-progress'

// A room says a bot is stuck only when it is, and never calls a long check stuck.

const MIN = 60_000
const at = (minute: number, body: AgentJournalItemBody): AgentJournalRenderItem => ({
  itemId: `${minute}-${body.kind}`,
  revision: 1,
  sequence: minute,
  observedAt: minute * MIN,
  body
})
const turn = at(0, { kind: 'turn', turnId: 't', state: 'running', startedAt: 0 })
const call = (
  minute: number,
  name: string,
  input: unknown,
  state: 'running' | 'completed' | 'failed' = 'completed'
) => at(minute, { kind: 'tool-call', name, input, state })
const background = (minute: number, state: 'working' | 'done') =>
  at(minute, {
    kind: 'message',
    role: 'system',
    blocks: [
      {
        type: 'background-task',
        taskId: 'b',
        kind: 'command',
        label: "Set-Location 'D:\\repo'; $env:A='1'; pnpm check:changed",
        state,
        startedAt: minute * MIN
      }
    ]
  })

describe('botGroupTurnProgress', () => {
  it('calls a silent turn stuck after three minutes, but not one running a command', () => {
    const quiet = botGroupTurnProgress([turn, call(1, 'read_file', { file_path: '/r/a.ts' })])!
    expect(quiet.current).toMatchObject({ phase: 'looking', detail: 'a.ts', commandRunning: false })
    expect(botGroupTurnStall(quiet, 3 * MIN)).toBeNull()
    expect(botGroupTurnStall(quiet, 4 * MIN)).toEqual({ kind: 'quiet', ms: 3 * MIN })

    // Antigravity ends the call at once and leaves the command running behind it.
    const checking = botGroupTurnProgress([
      turn,
      call(1, 'execute', { command: 'pnpm check:changed' }),
      background(1, 'working')
    ])!
    expect(checking.current).toMatchObject({
      phase: 'checking',
      detail: 'pnpm check:changed',
      commandRunning: true
    })
    expect(botGroupTurnStall(checking, 9 * MIN)).toBeNull()
    expect(botGroupTurnStall(checking, 11 * MIN)).toEqual({ kind: 'long-command', ms: 10 * MIN })
  })

  it('never calls a turn stuck while it waits for its owner, and says nothing once it ended', () => {
    const asked = botGroupTurnProgress([
      turn,
      at(1, {
        kind: 'approval',
        title: 'Run it?',
        detail: null,
        options: [],
        resolution: { state: 'pending', selectedOptionId: null, resolvedBy: null, resolvedAt: null }
      })
    ])!
    expect(asked.asking).toBe(true)
    expect(botGroupTurnStall(asked, 60 * MIN)).toBeNull()
    expect(
      botGroupTurnProgress([
        at(0, { kind: 'turn', turnId: 't', state: 'completed', startedAt: 0, outcome: 'success' })
      ])
    ).toBeNull()
  })

  it('counts each changed file once, however its path is written, and no failed edit', () => {
    const progress = botGroupTurnProgress([
      turn,
      call(1, 'edit_file', { file_path: 'D:\\repo\\src\\a.ts' }),
      at(1, {
        kind: 'diff',
        path: '/D:/repo/src/a.ts',
        patch: { head: '', byteLength: 0, digest: '', truncated: false }
      }),
      call(2, 'edit_file', { file_path: 'D:\\repo\\src\\b.ts' }, 'failed'),
      call(3, 'write', { path: '/repo/src/c.ts', content: '' })
    ])!
    expect(progress.changedFiles).toBe(2)
    expect(progress.stages).toEqual([{ phase: 'editing', ms: 2 * MIN }])
  })

  it('names the check in a batch of commands', () => {
    const progress = botGroupTurnProgress([
      turn,
      call(1, 'fastsh/run_batch', { cmds: ['git status', 'A=1 pnpm check:changed'] }, 'running')
    ])!
    expect(progress.current).toMatchObject({
      phase: 'checking',
      detail: 'pnpm check:changed',
      commandRunning: true
    })
  })

  it('counts thought after a step as thinking, not as more of that step', () => {
    const progress = botGroupTurnProgress([
      turn,
      call(1, 'shell', { command: 'ls' }),
      at(2, { kind: 'message', role: 'reasoning', blocks: [{ type: 'text', text: 'Hm' }] })
    ])!
    expect(progress.current).toMatchObject({ phase: 'thinking', detail: null, since: 2 * MIN })
    expect(progress.stages).toEqual([
      { phase: 'looking', ms: MIN },
      { phase: 'thinking', ms: 0 }
    ])
    // A command still running stays named while the bot thinks beside it.
    const beside = botGroupTurnProgress([
      turn,
      call(1, 'shell', { command: 'pnpm test' }, 'running'),
      at(2, { kind: 'message', role: 'reasoning', blocks: [{ type: 'text', text: 'Hm' }] })
    ])!
    expect(beside.current).toMatchObject({ phase: 'checking', detail: 'pnpm test' })
  })

  it('tells reading, checking and other commands apart', () => {
    const phase = (command: string) => botToolStep('execute', command)?.phase
    expect(phase('git diff --stat -- tests/check.ts')).toBe('looking')
    expect(phase('cd /repo && rg -n "test" src')).toBe('looking')
    expect(phase('cd /repo && pnpm test src/a.test.ts')).toBe('checking')
    expect(phase("$env:CI='1'; cargo clippy")).toBe('checking')
    expect(phase('pnpm install')).toBe('running')
    const lead =
      "$OutputEncoding=[Console]::OutputEncoding=[Text.Encoding]::UTF8; $dir = 'C:\\a b'\n"
    expect(botToolStep('execute', `${lead}Set-Location $dir\ndotnet test`)).toEqual({
      phase: 'checking',
      detail: 'dotnet test',
      command: true
    })
    const joined = "[Console]::OutputEncoding=[Text.Encoding]::UTF8 $root = 'C:\\a' "
    expect(botToolStep('execute', `${joined}Set-Location $root pnpm test`)?.detail).toBe(
      'pnpm test'
    )
    expect(
      botToolStep('execute', "[Console]::OutputEncoding=[Text.Encoding]::UTF8 $root = 'C:…")
    ).toEqual({ phase: 'running', detail: null, command: true })
    expect(botToolStep('execute', "Set-Location 'C:\\Users\\me\\pro…")?.detail).toBeNull()
    expect(botToolStep('execute', '{"Arguments":{},"ServerName":"squad"}')?.detail).toBeNull()
    expect(botToolStep('write', '{}')).toEqual({ phase: 'editing', detail: null, command: false })
    expect(phase('git commit -m "fix the test"')).toBe('running')
  })

  it("leaves a tool's own guide file unnamed, but not the owner's file of that name", () => {
    const read = (path: string) => botToolStep('view_file', path)?.detail
    expect(read('C:\\d\\agy-sessions\\s1\\mcp\\squad_1a\\todos.json')).toBeNull()
    expect(read('/d/agy-sessions/s1/mcp/squad_1a/update_todos.js…')).toBeNull()
    expect(read('/repo/mcp/todos.json')).toBe('todos.json')
  })
})
