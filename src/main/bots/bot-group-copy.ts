// A group's own copy of its project: made the first time it is about to change code, kept through
// its merges, and deleted with the group once nothing in it exists nowhere else.
import { setTimeout as delay } from 'node:timers/promises'
import type { Repo } from '../../shared/repository/repo-types'
import type { BotGroup } from '../../shared/bots/bot-group'
import {
  botGroupCopyInUse,
  type BotGroupCode,
  type BotGroupCodeLeft,
  type BotGroupCopy
} from '../../shared/bots/bot-group-code'
import { BotFailureError } from '../../shared/bots/bot-failure-copy'
import { BOT_ITEM_OPEN_STATUSES } from '../../shared/bots/bot-items'
import { runKeyedSerializedOperation } from '../../shared/concurrency/keyed-serialized-operations'
import {
  hasLeftovers,
  readStatusPaths,
  readWorktreeLeftovers
} from '../squad/temp-worktree-leftovers'
import { sharedTempWorktreeManager as copies } from '../squad/temp-worktree-manager'
import { git, type TempWorktreeHandle } from '../squad/temp-worktree-records'
import { hasActiveBotGroupMembers, isBotGroupArchived } from './bot-group-cleanup-state'
import { groupCopySetupDone, prepareGroupCopy } from './bot-group-copy-setup'
import { botGroupProjectWay, resolveBotGroupRepo } from './bot-group-project-scope'
import type { BotGroupRuntime } from './bot-group-runtime'
import { closeGroupHiddenWindows } from './bot-group-hidden-windows'

export type GroupChangesStart =
  | { kind: 'no-project' }
  | { kind: 'in-place'; path: string; finishing: boolean }
  | { kind: 'copy'; copy: BotGroupCopy; projectPath: string; made: boolean }

const SETUP_WAIT_MS = 15_000

const queues = new WeakMap<BotGroupRuntime, Map<string, Promise<void>>>()

/** One at a time per group, apart from the room's own queue: git may take minutes. */
export function withGroupCode<T>(
  groups: BotGroupRuntime,
  groupId: string,
  work: () => Promise<T>
): Promise<T> {
  let queue = queues.get(groups)
  if (!queue) {
    queue = new Map()
    queues.set(groups, queue)
  }
  return runKeyedSerializedOperation(queue, groupId, work)
}

/** The folder this group changes code in, made now when it has none. Gives a quick setup the time to
 *  finish, so the caller hears how it ended. */
export async function startGroupChanges(
  groups: BotGroupRuntime,
  groupId: string
): Promise<GroupChangesStart> {
  const start = await openGroupCode(groups, groupId)
  if (start.kind !== 'copy') {
    return start
  }
  await Promise.race([
    groupCopySetupDone(groups, groupId),
    delay(SETUP_WAIT_MS, undefined, { ref: false })
  ])
  return { ...start, copy: groups.code.get(groupId).copy ?? start.copy }
}

function openGroupCode(groups: BotGroupRuntime, groupId: string): Promise<GroupChangesStart> {
  return withGroupCode(groups, groupId, async () => {
    const group = groups.store.get(groupId)
    if (isBotGroupArchived(group)) {
      throw new BotFailureError('groupArchived')
    }
    const found = resolveBotGroupRepo(groups.runtime, group)
    if (!found) {
      return { kind: 'no-project' }
    }
    const { repo } = found
    const code = groups.code.get(groupId)
    if (botGroupProjectWay(repo, code).kind === 'in-place') {
      return { kind: 'in-place', path: repo.path, finishing: code.finishing === true }
    }
    const kept = await copies.findOfGroup(repo.path, groupId)
    if (kept) {
      await copies.restoreFolder(kept)
      if (!code.merge?.ask) {
        await copies.catchUp(kept)
      }
      const copy = keepCopy(groups, groupId, repo, kept)
      if (copy.setup.state === 'preparing' || copy.setup.state === 'running') {
        void prepareGroupCopy(groups, groupId, repo, copy.path)
      }
      return { kind: 'copy', copy, projectPath: repo.path, made: false }
    }
    const leftBehind = (await readStatusPaths(repo.path)).length
    const handle = await copies.create({
      repoPath: repo.path,
      botId: 'group',
      taskId: group.name,
      groupId
    })
    const copy = keepCopy(groups, groupId, repo, handle, leftBehind)
    groups.runtime.notifyWorktreesChanged(repo.id)
    void prepareGroupCopy(groups, groupId, repo, copy.path)
    return { kind: 'copy', copy, projectPath: repo.path, made: true }
  })
}

/** Saves which copy git says is the group's; one already saved keeps its setup and notes. */
function keepCopy(
  groups: BotGroupRuntime,
  groupId: string,
  repo: Repo,
  handle: TempWorktreeHandle,
  leftBehind = 0
): BotGroupCopy {
  const { copy } = groups.code.update(groupId, (code) =>
    code.copy?.path === handle.worktreePath
      ? code
      : {
          ...code,
          copy: {
            repoId: repo.id,
            path: handle.worktreePath,
            branch: handle.tempBranch,
            target: handle.targetBranch,
            createdAt: handle.createdAt,
            ...(leftBehind > 0 ? { leftBehind } : {}),
            setup: { state: 'preparing' }
          }
        }
  )
  if (!copy) {
    throw new Error('The group’s copy was not saved.')
  }
  groups.changed()
  return copy
}

function repoOfCopy(groups: BotGroupRuntime, copy: BotGroupCopy): Repo {
  const repo = groups.runtime.listRepos().find((entry) => entry.id === copy.repoId)
  if (!repo) {
    throw new Error('The project of this copy is no longer in Squad.')
  }
  return repo
}

/** The group's copy as git knows it; null when git knows none. */
export async function findGroupCopy(
  groups: BotGroupRuntime,
  group: Pick<BotGroup, 'id' | 'projectId' | 'members'>
): Promise<TempWorktreeHandle | null> {
  const { copy } = groups.code.get(group.id)
  const repo = copy ? repoOfCopy(groups, copy) : resolveBotGroupRepo(groups.runtime, group)?.repo
  return repo && repo.kind !== 'folder' ? copies.findOfGroup(repo.path, group.id) : null
}

/** What deleting the group's copy would lose, and its branch's commit. Never throws: what can't be
 *  read is `unknown`. */
export async function readGroupCode(
  groups: BotGroupRuntime,
  groupId: string
): Promise<{ code: BotGroupCodeLeft; head: string | null }> {
  const { copy } = groups.code.shown(groupId)
  let head: string | null = null
  try {
    const handle = await findGroupCopy(groups, groups.store.get(groupId))
    if (!handle) {
      // Saved here but not known to git: somebody moved or detached it, so nothing is certain.
      return { code: copy ? { state: 'unknown', copy } : { state: 'none' }, head }
    }
    head = await git(handle.repoPath, ['rev-parse', '--verify', `refs/heads/${handle.tempBranch}`])
    const left = await readWorktreeLeftovers(handle)
    if (!hasLeftovers(left)) {
      return { code: { state: 'saved' }, head }
    }
    const kept = copy ?? copyOf(handle)
    return {
      code: left.offBranch
        ? { state: 'unknown', copy: kept }
        : {
            state: 'unsaved',
            uncommitted: left.uncommitted.length,
            unmerged: left.unmerged,
            localFiles: left.localFiles.length,
            copy: kept
          },
      head
    }
  } catch (error) {
    console.warn('[bot-groups] could not read what a group’s copy holds', groupId, error)
    return { code: copy ? { state: 'unknown', copy } : { state: 'none' }, head }
  }
}

const copyOf = (handle: TempWorktreeHandle): BotGroupCopy => ({
  repoId: '',
  path: handle.worktreePath,
  branch: handle.tempBranch,
  target: handle.targetBranch,
  createdAt: handle.createdAt,
  setup: { state: 'none' }
})

/** Deletes the group's copy and its merged branch when both are safe to lose; true when none is
 *  left. A group whose copy stays must not be deleted by a rule. */
export function dropSavedGroupCopy(groups: BotGroupRuntime, groupId: string): Promise<boolean> {
  return withGroupCode(groups, groupId, async () => {
    const group = groups.store.get(groupId)
    const { copy } = groups.code.get(groupId)
    try {
      const handle = await findGroupCopy(groups, group)
      if (!handle) {
        return copy === undefined
      }
      await closeGroupHiddenWindows(handle.worktreePath)
      const removal = await copies.removeIfSaved(handle)
      if (!removal.removed) {
        console.warn('[bot-groups] kept a group’s copy', groupId, removal)
        return false
      }
      groups.code.update(groupId, ({ copy: _copy, merge: _merge, ...rest }) => rest)
      if (copy) {
        groups.runtime.notifyWorktreesChanged(copy.repoId)
      }
      groups.changed()
      return true
    } catch (error) {
      console.warn('[bot-groups] kept a group’s copy it could not check', groupId, error)
      return false
    }
  })
}

/** The owner's switch. Turning it on gives up the copy, so its work must be merged first. */
export async function setGroupDirectEdit(
  groups: BotGroupRuntime,
  groupId: string,
  on: boolean
): Promise<BotGroupCode> {
  const code = groups.code.get(groupId)
  if (on && botGroupCopyInUse(code)) {
    if (await hasActiveBotGroupMembers(groups, groups.store.get(groupId))) {
      throw new BotFailureError('groupBusyCannotSwitchFolder')
    }
    if (!(await dropSavedGroupCopy(groups, groupId))) {
      throw new BotFailureError('groupCopyNotMerged')
    }
  }
  const next = groups.code.update(groupId, ({ directEdit: _was, ...rest }) =>
    on ? { ...rest, directEdit: true } : rest
  )
  groups.changed()
  return next
}

export async function hasWorkUnderWay(groups: BotGroupRuntime, group: BotGroup): Promise<boolean> {
  if (await hasActiveBotGroupMembers(groups, group)) {
    return true
  }
  const store = await groups.runtime.botItems.existingStore(false)
  if (!store) {
    return false
  }
  const chatIds = group.members.map((member) => member.sessionId)
  for (const { botId } of group.members) {
    const open = await store.list({ botId, chatIds, statuses: BOT_ITEM_OPEN_STATUSES, limit: 1 })
    if (open.items.length > 0) {
      return true
    }
  }
  return false
}

/** Ends the old way for a group from before copies, once what it had in hand is done. */
export async function settleFinishingGroup(
  groups: BotGroupRuntime,
  groupId: string
): Promise<void> {
  if (
    groups.code.shown(groupId).finishing &&
    !(await hasWorkUnderWay(groups, groups.store.get(groupId)))
  ) {
    groups.code.update(groupId, ({ finishing: _done, ...rest }) => rest)
    groups.changed()
  }
}

/** At startup: marks the groups an update found at work, and goes on with setups a restart cut short. */
export async function resumeGroupCode(groups: BotGroupRuntime): Promise<void> {
  const first = groups.code.claimFirstRun(Date.now())
  const list = groups.store.list()
  if (first) {
    // Marked before anything is awaited: a crash in between leaves them as they were.
    for (const { id } of list) {
      groups.code.update(id, (code) => ({ ...code, finishing: true }))
    }
  }
  for (const group of list) {
    try {
      await settleFinishingGroup(groups, group.id)
      const { copy } = groups.code.get(group.id)
      if (
        copy &&
        ['preparing', 'running'].includes(copy.setup.state) &&
        !isBotGroupArchived(group)
      ) {
        void prepareGroupCopy(groups, group.id, repoOfCopy(groups, copy), copy.path)
      }
    } catch (error) {
      console.warn('[bot-groups] could not resume a group’s code', group.id, error)
    }
  }
}
