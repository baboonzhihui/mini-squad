import { runKeyedSerializedOperation } from '../../shared/concurrency/keyed-serialized-operations'
import { squadGroupReplier } from '../../shared/bots/squad-group-roles'
import type { BotGroup, BotGroupMessage } from '../../shared/bots/bot-group'
import { isHostShuttingDown } from '../startup/quit/host-shutdown-state'
import type { OrchestrationDb } from '../runtime/orchestration/db/orchestration-db'
import {
  groupFinalCheckKey,
  GroupFinalCheckStore,
  type GroupFinalCheck,
  type GroupFinalCheckResult
} from '../runtime/orchestration/db/bot-groups/bot-group-final-checks-db'
import { git, type TempWorktreeHandle } from '../squad/temp-worktree-records'
import { readStatusPaths } from '../squad/temp-worktree-leftovers'
import { sharedTempWorktreeManager as copies } from '../squad/temp-worktree-manager'
import { isBotGroupArchived } from './bot-group-cleanup-state'
import { hasWorkUnderWay } from './bot-group-copy'
import { deliverWoken, reserveHandoffTurns } from './bot-group-handoff-wake'
import { isBotAgentEnabled } from './bot-group-agent-enabled'
import type { BotGroupRuntime } from './bot-group-runtime'

const RECHECK_MS = 60_000
export type GroupFinalCheckAssignment = 'deferred' | 'complete' | { head: string }

const targetHead = (handle: Pick<TempWorktreeHandle, 'repoPath' | 'targetBranch'>) =>
  git(handle.repoPath, ['rev-parse', '--verify', `refs/heads/${handle.targetBranch}`])

export function finalCheckInstructions(head: string): string {
  return `Run the project's documented complete check in this room's copy at commit ${head}. If the project specifies no complete check, skip it. Call merge_changes with check_head ${head} and check_result passed, failed or skipped to record what happened. Without that tool, use orca squad room merge --check-head ${head} --check-result <passed|failed|skipped>. Tell your owner the result.`
}

export class BotGroupFinalChecks {
  private readonly store: GroupFinalCheckStore
  private readonly locks = new Map<string, Promise<void>>()
  private timer: ReturnType<typeof setTimeout> | undefined
  private checking = false
  private closed = false

  constructor(
    private readonly groups: BotGroupRuntime,
    db: OrchestrationDb
  ) {
    this.store = new GroupFinalCheckStore(db.db)
    db.onClose(() => {
      this.closed = true
      clearTimeout(this.timer)
    })
  }

  locked<T>(
    handle: Pick<TempWorktreeHandle, 'repoPath' | 'targetBranch'>,
    task: () => Promise<T>
  ): Promise<T> {
    return runKeyedSerializedOperation(
      this.locks,
      groupFinalCheckKey(handle.repoPath, handle.targetBranch),
      task
    )
  }

  async merged(
    handle: TempWorktreeHandle,
    groupId: string,
    canCheckNow: boolean
  ): Promise<GroupFinalCheckAssignment> {
    const { repoPath, targetBranch: target } = handle
    const head = await targetHead(handle)
    const previous = this.store.get(repoPath, target)
    if (
      previous?.head === head &&
      (previous.state === 'passed' || previous.state === 'skipped' || previous.state === 'assigned')
    ) {
      return 'complete'
    }
    const check: GroupFinalCheck = { repoPath, target, head, groupId, state: 'waiting' }
    this.store.put(check)
    if (
      canCheckNow &&
      !(await this.otherChangesRemain(check)) &&
      (await this.atCheckedHead(handle, head))
    ) {
      this.store.put({ ...check, state: 'assigned' })
      this.schedule()
      return { head }
    }
    this.schedule()
    return 'deferred'
  }

  report(
    handle: TempWorktreeHandle,
    groupId: string,
    head: string,
    state: GroupFinalCheckResult
  ): Promise<boolean> {
    return this.locked(handle, async () => {
      const check = this.store.get(handle.repoPath, handle.targetBranch)
      if (
        check?.groupId !== groupId ||
        check.head !== head ||
        (check.state !== 'assigned' && check.state !== state)
      ) {
        return false
      }
      if ((await targetHead(handle)) !== head || !(await this.atCheckedHead(handle, head))) {
        return false
      }
      this.store.put({ ...check, state })
      return true
    })
  }

  schedule(delay = RECHECK_MS): void {
    if (this.current() && !this.checking && !this.timer && this.store.outstanding().length > 0) {
      this.timer = setTimeout(() => {
        this.timer = undefined
        void this.reconcile()
      }, delay).unref()
    }
  }

  groupRetired(): void {
    clearTimeout(this.timer)
    this.timer = undefined
    this.schedule(0)
  }

  private current(): boolean {
    return !this.closed && !isHostShuttingDown()
  }

  private async atCheckedHead(handle: TempWorktreeHandle, head: string): Promise<boolean> {
    return (
      (await git(handle.worktreePath, ['rev-parse', '--verify', 'HEAD'])) === head &&
      (await readStatusPaths(handle.worktreePath)).length === 0
    )
  }

  private async otherChangesRemain(check: GroupFinalCheck): Promise<boolean> {
    const rooms = new Map(this.groups.store.listing().map((group) => [group.id, group]))
    for (const handle of await copies.list(check.repoPath)) {
      if (
        !handle.groupId ||
        handle.groupId === check.groupId ||
        handle.targetBranch !== check.target
      ) {
        continue
      }
      const group = rooms.get(handle.groupId)
      if (!group || isBotGroupArchived(group) || !(await hasWorkUnderWay(this.groups, group))) {
        continue
      }
      const outstanding = await git(check.repoPath, [
        'rev-list',
        '--count',
        `${check.head}..refs/heads/${handle.tempBranch}`
      ])
      if (outstanding !== '0' || (await readStatusPaths(handle.worktreePath)).length > 0) {
        return true
      }
    }
    return false
  }

  private async reconcile(): Promise<void> {
    if (!this.current()) {
      return
    }
    this.checking = true
    try {
      for (const check of this.store.outstanding()) {
        await this.locked({ repoPath: check.repoPath, targetBranch: check.target }, () =>
          this.reconcileBranch(check)
        ).catch((error: unknown) =>
          console.warn('[bot-groups] could not assign the complete check', error)
        )
      }
    } finally {
      this.checking = false
      this.schedule()
    }
  }

  private async reconcileBranch(snapshot: GroupFinalCheck): Promise<void> {
    if (!this.current()) {
      return
    }
    const check = this.store.get(snapshot.repoPath, snapshot.target)
    if (!check || (check.state !== 'waiting' && check.state !== 'assigned')) {
      return
    }
    const rooms = new Map(
      this.groups.store
        .listing()
        .filter((group) => !isBotGroupArchived(group))
        .map((group) => [group.id, group])
    )
    if (check.state === 'assigned' && rooms.has(check.groupId)) {
      return
    }
    const candidates = (await copies.list(check.repoPath))
      .flatMap((handle) => {
        const group = handle.groupId && rooms.get(handle.groupId)
        return group && handle.targetBranch === check.target ? [{ group, handle }] : []
      })
      .sort(
        (a, b) =>
          Number(b.group.id === check.groupId) - Number(a.group.id === check.groupId) ||
          b.handle.createdAt - a.handle.createdAt
      )
    if (!this.current()) {
      return
    }
    const first = candidates[0]
    if (!first) {
      this.store.remove(check.repoPath, check.target)
      return
    }
    const head = await targetHead(first.handle)
    if (await this.otherChangesRemain({ ...check, head })) {
      return
    }
    for (const { group, handle } of candidates) {
      await copies.restoreFolder(handle)
      await copies.catchUp(handle)
      if (!this.current() || !(await this.atCheckedHead(handle, head))) {
        continue
      }
      const line = await runKeyedSerializedOperation(this.groups.queues, group.id, () =>
        this.reserveWake(group, { ...check, groupId: group.id, head })
      )
      if (line) {
        this.groups.changed(line.groupId)
        deliverWoken(this.groups, [line])
        return
      }
    }
  }

  private async reserveWake(
    group: BotGroup,
    check: GroupFinalCheck
  ): Promise<BotGroupMessage | null> {
    if (
      !this.current() ||
      !this.groups.runtime.bots.enabled() ||
      isBotGroupArchived(this.groups.store.get(group.id))
    ) {
      return null
    }
    const eligible = this.groups.runtime.bots
      .list()
      .filter(
        (bot) =>
          !bot.paused &&
          isBotAgentEnabled(this.groups.runtime, bot.agent) &&
          group.members.some(({ botId }) => bot.id === botId)
      )
    const bot = squadGroupReplier(eligible) ?? eligible[0]
    if (!bot) {
      return null
    }
    const id = `complete-check:${group.id}:${check.head}`
    const { turns, contexts } = await reserveHandoffTurns(
      this.groups,
      { groupId: group.id, rootRequestId: id },
      [bot.id]
    )
    if (turns.length === 0 || !this.current()) {
      return null
    }
    this.groups.store.transaction(() => {
      if (!this.groups.store.message(id)) {
        this.groups.store.append(
          {
            id,
            groupId: group.id,
            author: { kind: 'bot', id: 'orca:squad', name: 'Squad' },
            finalCheckWake: true,
            text: finalCheckInstructions(check.head),
            createdAt: Date.now(),
            turns
          },
          contexts
        )
      }
      this.store.put({ ...check, state: 'assigned' })
    })
    return this.groups.store.message(id)
  }
}
