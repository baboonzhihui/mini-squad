// Brings a group's work back to the branch it was made from: asked of the owner once, then merged in
// turn with the project's other groups. A conflict is the group's own to settle, in its own copy.
import type { BotGroupMerge } from '../../shared/bots/bot-group-code'
import { git } from '../squad/temp-worktree-records'
import type { TempWorktreeHandle } from '../squad/temp-worktree-records'
import { sharedTempWorktreeManager as copies } from '../squad/temp-worktree-manager'
import type { MergeRefusal } from '../squad/temp-worktree-merge'
import { findGroupCopy, withGroupCode } from './bot-group-copy'
import type { MergeAnswer, MergeQuestionKind } from './bot-group-merge-question'
import { resolveBotGroupProjectScope } from './bot-group-project-scope'
import type { BotGroupRuntime } from './bot-group-runtime'
import type { GroupFinalCheckAssignment } from './bot-group-final-checks'

/** Conflicts in a row before the owner decides. */
export const MAX_MERGE_CONFLICTS = 2

type MergeAsk = NonNullable<BotGroupMerge['ask']>

/** How the calling bot's question reaches the owner, and their answer comes back. */
export type MergeAsker = {
  ask(
    kind: MergeQuestionKind,
    facts: { target: string; commits: number }
  ): Promise<Pick<MergeAsk, 'itemUid' | 'eventId'>>
  answer(ask: MergeAsk): Promise<MergeAnswer>
  /** Closes the to-do an answered question was on. */
  settle(ask: MergeAsk): Promise<void>
}

export type GroupMergeOutcome =
  | { kind: 'nothing'; why: 'in-place' | 'no-copy' }
  | { kind: 'asked' | 'waiting'; question: MergeQuestionKind }
  | { kind: 'declined'; said: string }
  | GroupMergeEnd

/** `changed`: there are commits its owner was not shown. */
export type GroupMergeEnd =
  | { kind: 'refused'; reason: MergeRefusal | 'changed'; message: string }
  | { kind: 'merged'; target: string; check: GroupFinalCheckAssignment }

export function mergeGroupChanges(
  groups: BotGroupRuntime,
  groupId: string,
  asker: MergeAsker
): Promise<GroupMergeOutcome> {
  return withGroupCode(groups, groupId, async () => {
    const group = groups.store.get(groupId)
    const way = resolveBotGroupProjectScope(groups.runtime, group)?.way
    const handle = way?.kind === 'copy' ? await findGroupCopy(groups, group) : null
    if (!handle) {
      return { kind: 'nothing', why: way?.kind === 'in-place' ? 'in-place' : 'no-copy' }
    }
    const answered = await settleAsk(groups, groupId, handle, asker)
    if (answered) {
      return answered
    }
    const { merge } = groups.code.get(groupId)
    const refusal = await copies.checkMerge(handle)
    if (refusal) {
      // A restart between the merge and its record: the approved work is already there.
      return refusal.reason === 'empty' && merge?.approvedHead
        ? groups.finalChecks.locked(handle, () => recordMerged(groups, groupId, handle, true))
        : { kind: 'refused', reason: refusal.reason, message: refusal.message }
    }
    if (!(await isApproved(handle, merge?.approvedHead))) {
      return putQuestion(groups, groupId, handle, asker, 'merge')
    }
    if ((merge?.conflicts ?? 0) >= MAX_MERGE_CONFLICTS) {
      return putQuestion(groups, groupId, handle, asker, 'conflict')
    }
    const result = await groups.finalChecks.locked(handle, async () => {
      const merge = await copies.mergeBack(handle)
      return merge.merged ? recordMerged(groups, groupId, handle, true) : merge
    })
    if ('kind' in result) {
      return result
    }
    if (result.reason === 'conflict') {
      const conflicts = (merge?.conflicts ?? 0) + 1
      saveMerge(groups, groupId, (was) => ({ ...was, conflicts }))
      if (conflicts >= MAX_MERGE_CONFLICTS) {
        return putQuestion(groups, groupId, handle, asker, 'conflict')
      }
    }
    return { kind: 'refused', reason: result.reason, message: result.message }
  })
}

/** The owner merges a group's work from the cleanup page or its archive question: pressing it is their
 *  yes, for the commit they were shown. Also gives the question of its bots this answers. */
export function mergeGroupForOwner(
  groups: BotGroupRuntime,
  groupId: string,
  head: string
): Promise<{ outcome: GroupMergeEnd; answered: MergeAsk | undefined }> {
  return withGroupCode(groups, groupId, async () => {
    const answered = groups.code.get(groupId).merge?.ask
    const handle = await findGroupCopy(groups, groups.store.get(groupId))
    const refused = (reason: MergeRefusal | 'changed', message: string) => ({
      outcome: { kind: 'refused' as const, reason, message },
      answered: undefined
    })
    if (!handle || (await headOf(handle)) !== head) {
      return refused('changed', '这份代码刚刚有变化')
    }
    const refusal = await copies.checkMerge(handle)
    if (refusal) {
      return refused(refusal.reason, refusal.message)
    }
    return groups.finalChecks.locked(handle, async () => {
      const result = await copies.mergeBack(handle)
      return result.merged
        ? { outcome: await recordMerged(groups, groupId, handle, false), answered }
        : refused(result.reason, result.message)
    })
  })
}

function saveMerge(
  groups: BotGroupRuntime,
  groupId: string,
  change: (merge: BotGroupMerge) => BotGroupMerge
): void {
  groups.code.update(groupId, (code) => ({
    ...code,
    merge: change(code.merge ?? { conflicts: 0 })
  }))
}

/** Takes the owner's answer to an open question; null when none stands in the way of going on. */
async function settleAsk(
  groups: BotGroupRuntime,
  groupId: string,
  handle: TempWorktreeHandle,
  asker: MergeAsker
): Promise<GroupMergeOutcome | null> {
  const ask = groups.code.get(groupId).merge?.ask
  if (!ask) {
    return null
  }
  const answer = await asker.answer(ask)
  if (answer.state === 'waiting') {
    return { kind: 'waiting', question: ask.kind }
  }
  saveMerge(groups, groupId, ({ ask: _settled, ...merge }) =>
    answer.state !== 'yes'
      ? merge
      : ask.kind === 'merge'
        ? { conflicts: 0, approvedHead: ask.head }
        : { ...merge, conflicts: 0 }
  )
  if (answer.state !== 'dropped') {
    await asker.settle(ask)
  }
  // If new commits landed after a decline, fall through and send a fresh formal confirmation.
  if (answer.state === 'no' && (await isApproved(handle, ask.head))) {
    return { kind: 'declined', said: answer.said }
  }
  return null
}

const headOf = (handle: TempWorktreeHandle): Promise<string> =>
  git(handle.repoPath, ['rev-parse', '--verify', `refs/heads/${handle.tempBranch}`])

/** A yes covers what the owner was asked about and the merges that settle its conflicts, not work
 *  committed since. */
async function isApproved(
  { repoPath, tempBranch, targetBranch }: TempWorktreeHandle,
  approvedHead: string | undefined
): Promise<boolean> {
  if (!approvedHead) {
    return false
  }
  const since = await git(repoPath, [
    'rev-list',
    '--count',
    '--no-merges',
    `refs/heads/${tempBranch}`,
    `^${approvedHead}`,
    `^refs/heads/${targetBranch}`
  ])
  return since === '0'
}

async function putQuestion(
  groups: BotGroupRuntime,
  groupId: string,
  handle: TempWorktreeHandle,
  asker: MergeAsker,
  kind: MergeQuestionKind
): Promise<GroupMergeOutcome> {
  const { repoPath, tempBranch, targetBranch } = handle
  const range = `refs/heads/${targetBranch}..refs/heads/${tempBranch}`
  const commits = Number(await git(repoPath, ['rev-list', '--count', '--no-merges', range]))
  const head = await headOf(handle)
  const asked = await asker.ask(kind, { target: targetBranch, commits })
  saveMerge(groups, groupId, (merge) => ({ ...merge, ask: { kind, head, ...asked } }))
  return { kind: 'asked', question: kind }
}

async function recordMerged(
  groups: BotGroupRuntime,
  groupId: string,
  handle: TempWorktreeHandle,
  canCheckNow: boolean
): Promise<GroupMergeEnd> {
  const { copy } = groups.code.update(groupId, ({ merge: _done, ...code }) => ({
    ...code,
    // What the project folder held back when the copy was made is no news after a merge.
    ...(code.copy ? { copy: { ...code.copy, leftBehind: undefined } } : {})
  }))
  if (copy) {
    groups.runtime.notifyWorktreesChanged(copy.repoId)
  }
  groups.changed()
  const check = await groups.finalChecks
    .merged(handle, groupId, canCheckNow)
    .catch((error: unknown) => {
      console.warn('[bot-groups] could not assign the complete check after merge', error)
      groups.finalChecks.schedule()
      return 'deferred' as const
    })
  return { kind: 'merged', target: handle.targetBranch, check }
}
