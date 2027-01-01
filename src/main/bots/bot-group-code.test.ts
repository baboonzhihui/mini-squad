import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it, onTestFinished, vi } from 'vitest'
import type { BotItemsRemote } from './bot-items-ops'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { OrchestrationDb } from '../runtime/orchestration/db/orchestration-db'
import { BOT_GROUP_CLEANUP_DAY_MS } from '../../shared/bots/bot-group-cleanup-policy'
import { runBotGroupCleanupPass } from './bot-group-cleanup-pass'
import { resumeGroupCode, setGroupDirectEdit, startGroupChanges } from './bot-group-copy'
import { mergeGroupChanges, type MergeAsker } from './bot-group-merge'
import { GroupFinalCheckStore } from '../runtime/orchestration/db/bot-groups/bot-group-final-checks-db'
import type { MergeAnswer } from './bot-group-merge-question'
import { BotGroupRuntime, runtimeBotGroups } from './bot-group-runtime'

// What may never go wrong between a group's own copy and its project: work merged without its owner's
// yes, or deleted while it exists nowhere else. Real git, real store.

function git(cwd: string, ...args: string[]): string {
  return execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()
}

function commit(path: string, file: string, text: string): void {
  writeFileSync(join(path, file), text)
  git(path, 'add', '.')
  git(path, 'commit', '-qm', `change ${file}`)
}

/** A project two groups are bound to, `openItems` of theirs still open. */
function project(openItems = 0) {
  const root = realpathSync.native(mkdtempSync(join(tmpdir(), 'squad-group-code-')))
  const path = join(root, 'project')
  execFileSync('git', ['init', '-q', '-b', 'main', path])
  git(path, 'config', 'user.name', 'Test')
  git(path, 'config', 'user.email', 'test@example.com')
  git(path, 'config', 'core.autocrlf', 'false')
  commit(path, 'shared.txt', 'one\n')
  const databasePath = join(root, 'orchestration.db')
  let db = new OrchestrationDb(databasePath)
  onTestFinished(() => {
    db.close()
    rmSync(root, { recursive: true, force: true, maxRetries: 5 })
  })
  const items = { open: openItems }
  const list = async () => ({ items: Array.from({ length: items.open }, () => ({})) })
  const store: Pick<BotItemsRemote, never> & { list: typeof list } = { list }
  const repo = { id: 'repo-1', path, displayName: 'Shop', badgeColor: '', addedAt: 0 }
  const settings = { groupCleanupPolicy: undefined }
  const ports = {
    getOrchestrationDb: () => db,
    getExistingOrchestrationDb: () => db,
    bots: { enabled: () => true, list: () => [], systemBot: () => null },
    // Its reads need their `this`, as the real one's do: one that loses it holds back every cleanup.
    botItems: {
      store: () => store,
      async existingStore() {
        return this.store()
      },
      forgetChats: async () => {}
    },
    notifyBotGroupsChanged: () => {},
    notifyWorktreesChanged: () => {},
    deleteFolderWorkspace: async () => {},
    listRepos: () => [repo],
    listProjects: () => [{ id: 'shop', displayName: 'Shop', sourceRepoIds: ['repo-1'] }],
    requireStore: () => ({ getSettings: () => settings, getProjects: () => [], getRepos: () => [] })
  }
  const runtime: OrcaRuntimeService = Object.assign(Object.create(null), ports)
  const groups = runtimeBotGroups(runtime)
  for (const id of ['aaaaaaaa-1', 'bbbbbbbb-2']) {
    groups.store.put({
      id,
      name: id,
      hostId: 'local',
      revision: 1,
      folder: `group-${id}`,
      folderWorkspaceId: `home-${id}`,
      projectId: 'shop',
      createdAt: 1,
      lastActivityAt: 1,
      members: [{ botId: 'bot', sessionId: `bot-group-member-${id}` }],
      replyMode: { kind: 'mentions' }
    })
  }
  const start = async (id: string, by = groups) => {
    const made = await startGroupChanges(by, id)
    if (made.kind !== 'copy') {
      throw new Error(`no copy: ${made.kind}`)
    }
    await vi.waitFor(() => expect(by.code.get(id).copy?.setup.state).toBe('none'), 20_000)
    return made
  }
  const reopen = () => {
    db.close()
    db = new OrchestrationDb(databasePath)
    return { groups: new BotGroupRuntime(runtime), db }
  }
  return { path, db, groups, runtime, items, start, reopen }
}

/** The owner's answers in turn; asking past the last one waits. */
function owner(...answers: MergeAnswer[]): MergeAsker & { asked: string[] } {
  const asked: string[] = []
  return {
    asked,
    ask: async (kind) => {
      asked.push(kind)
      return { itemUid: `item-${asked.length}`, eventId: asked.length }
    },
    answer: async () => answers.shift() ?? { state: 'waiting' },
    settle: async () => {}
  }
}

const A = 'aaaaaaaa-1'
const B = 'bbbbbbbb-2'

it('merges only after the owner’s yes, and asks again for work committed since', async () => {
  const { path, groups, start } = project()
  const { copy } = await start(A)
  commit(copy.path, 'work.txt', 'first')
  const before = git(path, 'rev-parse', 'main')

  const asker = owner({ state: 'waiting' }, { state: 'no', said: 'later' }, { state: 'yes' })
  expect(await mergeGroupChanges(groups, A, asker)).toMatchObject({ kind: 'asked' })
  expect(await mergeGroupChanges(groups, A, asker)).toMatchObject({ kind: 'waiting' })
  expect(await mergeGroupChanges(groups, A, asker)).toEqual({ kind: 'declined', said: 'later' })
  expect(await mergeGroupChanges(groups, A, asker)).toMatchObject({ kind: 'asked' })
  commit(copy.path, 'more.txt', 'unseen')
  // The yes was for the first commit only.
  expect(await mergeGroupChanges(groups, A, asker)).toMatchObject({ kind: 'asked' })
  expect(git(path, 'rev-parse', 'main')).toBe(before)

  expect(await mergeGroupChanges(groups, A, owner({ state: 'yes' }))).toMatchObject({
    kind: 'merged',
    target: 'main'
  })
  expect(readFileSync(join(path, 'more.txt'), 'utf8')).toBe('unseen')
})

it('replaces a declined merge confirmation directly with a fresh one after new commits', async () => {
  const { path, groups, start } = project()
  const { copy } = await start(A)
  commit(copy.path, 'work.txt', 'first')

  const asker = owner({ state: 'no', said: 'wait' }, { state: 'yes' })
  expect(await mergeGroupChanges(groups, A, asker)).toEqual({ kind: 'asked', question: 'merge' })
  commit(copy.path, 'work.txt', 'second')

  // New commit after decline: clears the declined ask and posts one fresh formal confirmation immediately.
  expect(await mergeGroupChanges(groups, A, asker)).toEqual({ kind: 'asked', question: 'merge' })
  expect(asker.asked).toEqual(['merge', 'merge'])

  // Owner picks yes: next call merges with no second confirmation.
  expect(await mergeGroupChanges(groups, A, asker)).toMatchObject({
    kind: 'merged',
    target: 'main'
  })
  expect(asker.asked).toEqual(['merge', 'merge'])
  expect(readFileSync(join(path, 'work.txt'), 'utf8')).toBe('second')
})

it.each(['one after the other', 'at the same time'] as const)(
  'assigns the complete check only after both active rooms merge %s',
  async (mode) => {
    const { path, db, groups, start } = project(1)
    const first = await start(A)
    const second = await start(B)
    commit(first.copy.path, 'first.txt', 'first')
    commit(second.copy.path, 'second.txt', 'second')
    const a = owner({ state: 'yes' })
    const b = owner({ state: 'yes' })
    await mergeGroupChanges(groups, A, a)
    await mergeGroupChanges(groups, B, b)
    const merged =
      mode === 'one after the other'
        ? [await mergeGroupChanges(groups, A, a), await mergeGroupChanges(groups, B, b)]
        : await Promise.all([mergeGroupChanges(groups, A, a), mergeGroupChanges(groups, B, b)])
    const head = git(path, 'rev-parse', 'main')
    expect(merged.map((entry) => (entry.kind === 'merged' ? entry.check : entry.kind))).toContain(
      'deferred'
    )
    expect(
      merged.filter((entry) => entry.kind === 'merged' && typeof entry.check === 'object')
    ).toHaveLength(1)
    expect(new GroupFinalCheckStore(db.db).get(path, 'main')).toMatchObject({
      head,
      state: 'assigned'
    })
  }
)

// Real Git repositories and worktrees, then a wait for the reassignment.
it('restores the owed complete check and assigns it to the merged room when its peer drops out', async () => {
  const { start, groups, path, runtime, reopen } = project(1)
  const first = await start(A)
  const second = await start(B)
  commit(first.copy.path, 'first.txt', 'first')
  commit(second.copy.path, 'second.txt', 'second')
  const approval = owner({ state: 'yes' })
  await mergeGroupChanges(groups, A, approval)
  expect(await mergeGroupChanges(groups, A, approval)).toMatchObject({ check: 'deferred' })
  const { groups: restored, db } = reopen()
  const store = new GroupFinalCheckStore(db.db)
  const head = git(path, 'rev-parse', 'main')
  expect(store.get(path, 'main')).toMatchObject({ head, groupId: A, state: 'waiting' })
  restored.store.archive(B, 1_798_000_000_000)
  Object.assign(runtime.bots, {
    list: () => [{ id: 'bot', name: 'Tester', avatar: null, agent: 'claude' }]
  })
  restored.finalChecks.groupRetired()
  await vi.waitFor(
    () => {
      expect(store.get(path, 'main')).toMatchObject({ head, groupId: A, state: 'assigned' })
      expect(restored.store.message(`complete-check:${A}:${head}`)?.turns[0]?.botId).toBe('bot')
    },
    { timeout: 22_000, interval: 100 }
  )
}, 45_000)

// Real Git repositories and worktrees, then a wait for the reassignment.
it('transfers an assigned complete check after archive, then clears it when both rooms are gone', async () => {
  const { groups, start, db, path, runtime } = project()
  const first = await start(A)
  await start(B)
  commit(first.copy.path, 'first.txt', 'first')
  const approval = owner({ state: 'yes' })
  await mergeGroupChanges(groups, A, approval)
  expect(await mergeGroupChanges(groups, A, approval)).toMatchObject({
    check: { head: git(path, 'rev-parse', 'main') }
  })
  const store = new GroupFinalCheckStore(db.db)
  Object.assign(runtime.bots, {
    list: () => [{ id: 'bot', name: 'Tester', avatar: null, agent: 'claude' }]
  })
  await groups.archive(A)
  await vi.waitFor(
    () => expect(store.get(path, 'main')).toMatchObject({ groupId: B, state: 'assigned' }),
    { timeout: 12_000, interval: 100 }
  )
  const head = git(path, 'rev-parse', 'main')
  expect(groups.store.message(`complete-check:${B}:${head}`)).toMatchObject({
    author: { kind: 'bot', id: 'orca:squad' },
    finalCheckWake: true
  })
  groups.store.deleteGroup(B)
  groups.finalChecks.groupRetired()
  await vi.waitFor(() => expect(store.get(path, 'main')).toBeNull())
}, 45_000)

it('lets a group settle one conflict, and asks its owner at the second', async () => {
  const { path, groups, start } = project()
  const { copy } = await start(A)
  commit(copy.path, 'shared.txt', 'group\n')
  commit(path, 'shared.txt', 'owner\n')

  const asker = owner({ state: 'yes' }, { state: 'yes' })
  await mergeGroupChanges(groups, A, asker)
  expect(await mergeGroupChanges(groups, A, asker)).toMatchObject({
    kind: 'refused',
    reason: 'conflict'
  })
  expect(await mergeGroupChanges(groups, A, asker)).toEqual({ kind: 'asked', question: 'conflict' })
  expect(readFileSync(join(path, 'shared.txt'), 'utf8')).toBe('owner\n')
  expect(readFileSync(join(copy.path, 'shared.txt'), 'utf8')).toBe('group\n')

  expect(() => git(copy.path, 'merge', 'main')).toThrow()
  commit(copy.path, 'shared.txt', 'both\n')
  // Settling the conflict is no new work: the first yes still holds.
  expect(await mergeGroupChanges(groups, A, asker)).toMatchObject({ kind: 'merged' })
  expect(asker.asked).toEqual(['merge', 'conflict'])
  expect(readFileSync(join(path, 'shared.txt'), 'utf8')).toBe('both\n')
})

it('finds its copy again after a restart that lost the saved row', async () => {
  const { path, db, runtime, start } = project()
  const { copy } = await start(A)
  writeFileSync(join(copy.path, 'work.txt'), 'unsaved')
  db.db.exec('DELETE FROM bot_group_code')

  const again = await start(A, new BotGroupRuntime(runtime))
  expect(again).toMatchObject({ made: false, copy: { path: copy.path, branch: copy.branch } })
  expect(readFileSync(join(copy.path, 'work.txt'), 'utf8')).toBe('unsaved')
  expect(git(path, 'worktree', 'list').split('\n')).toHaveLength(2)
})

it('deletes an expired group with its merged copy, and keeps one whose work is only there', async () => {
  const { path, groups, runtime, start } = project()
  const merged = (await start(A)).copy
  const unmerged = (await start(B)).copy
  commit(merged.path, 'done.txt', 'done')
  const yes = owner({ state: 'yes' })
  await mergeGroupChanges(groups, A, yes)
  await mergeGroupChanges(groups, A, yes)
  git(unmerged.path, 'update-index', '--skip-worktree', 'shared.txt')
  writeFileSync(join(unmerged.path, 'shared.txt'), 'hidden from git status\n')
  const now = Date.parse('2026-12-01T09:00:00Z')
  groups.store.migrateCleanupActivityTimers(now)
  groups.store.archive(A, now)
  groups.store.archive(B, now)

  await runBotGroupCleanupPass({
    runtime,
    store: Object.assign(Object.create(null), { getSettings: () => ({}) }),
    historyDirectory: join(path, '..'),
    now: now + 30 * BOT_GROUP_CLEANUP_DAY_MS
  })
  expect(groups.store.list().map((group) => group.id)).toEqual([B])
  expect(existsSync(merged.path)).toBe(false)
  expect(git(path, 'branch', '--list', merged.branch)).toBe('')
  expect(readFileSync(join(unmerged.path, 'shared.txt'), 'utf8')).toBe('hidden from git status\n')
})

it('gives up its copy for the project folder only once the copy is merged', async () => {
  const { groups, start } = project()
  const { copy } = await start(A)
  commit(copy.path, 'work.txt', 'done')
  await expect(setGroupDirectEdit(groups, A, true)).rejects.toThrow('not merged')
  expect(existsSync(join(copy.path, 'work.txt'))).toBe(true)
  await mergeGroupChanges(groups, A, owner())
  await mergeGroupChanges(groups, A, owner({ state: 'yes' }))
  expect(await setGroupDirectEdit(groups, A, true)).toMatchObject({ directEdit: true })
  expect(await startGroupChanges(groups, A)).toMatchObject({ kind: 'in-place' })
})

it('lets a group from before copies finish its open work in the project folder', async () => {
  const { path, groups, items, start } = project(1)
  await resumeGroupCode(groups)
  expect(await startGroupChanges(groups, A)).toEqual({ kind: 'in-place', path, finishing: true })
  items.open = 0
  await resumeGroupCode(groups)
  expect(await start(A)).toMatchObject({ made: true })
})
