import {
  evaluateBotGroupCleanup,
  getDefaultBotGroupCleanupPolicy
} from '../../shared/bots/bot-group-cleanup-policy'
import { errorMessage } from '../../shared/errors/error-message'
import { runKeyedSerializedOperation } from '../../shared/concurrency/keyed-serialized-operations'
import type { RuntimeStore } from '../runtime/construction/runtime-store-contract'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { hasActiveBotGroupMembers, hasUnansweredBotGroupQuestions } from './bot-group-cleanup-state'
import {
  appendDeletedBotGroupRecord,
  extractBotGroupConclusion,
  type DeletedBotGroupRecord
} from './bot-group-deleted-records'
import { git } from '../squad/temp-worktree-records'
import { dropSavedGroupCopy, findGroupCopy, settleFinishingGroup } from './bot-group-copy'
import { deleteBotGroupUnlocked } from './bot-group-deletion'
import { runtimeBotGroups, type BotGroupRuntime } from './bot-group-runtime'

export function isBotGroupCleanupEnabled(store: RuntimeStore): boolean {
  const policy = store.getSettings().groupCleanupPolicy ?? getDefaultBotGroupCleanupPolicy()
  return policy.autoArchive.enabled || policy.autoDelete.enabled
}

export function botGroupCleanupPolicyKey(store: RuntimeStore): string {
  return JSON.stringify(store.getSettings().groupCleanupPolicy ?? getDefaultBotGroupCleanupPolicy())
}

export async function runBotGroupCleanupPassSafe(args: {
  runtime: OrcaRuntimeService
  store: RuntimeStore
  historyDirectory: string
  now: number
  signal?: AbortSignal
}): Promise<string | undefined> {
  try {
    await runBotGroupCleanupPass(args)
    return undefined
  } catch (cause) {
    return errorMessage(cause)
  }
}

/** The last commit of the group's branch, for its deleted record; undefined when it has no copy. */
async function readCopyRecord(
  groups: BotGroupRuntime,
  group: Parameters<typeof findGroupCopy>[1]
): Promise<DeletedBotGroupRecord['code']> {
  const handle = await findGroupCopy(groups, group)
  return handle
    ? {
        branch: handle.tempBranch,
        target: handle.targetBranch,
        commit: await git(handle.repoPath, ['rev-parse', `refs/heads/${handle.tempBranch}`])
      }
    : undefined
}

export type BotGroupCleanupPassResult = {
  archived: number
  deleted: number
}

/** Runs one single-step cleanup pass over all bot groups: unarchived groups can only be archived,
 *  never deleted in the same pass. */
export async function runBotGroupCleanupPass(args: {
  runtime: OrcaRuntimeService
  store: RuntimeStore
  historyDirectory: string
  now: number
  signal?: AbortSignal
}): Promise<BotGroupCleanupPassResult> {
  if (!args.runtime.bots?.enabled?.()) {
    return { archived: 0, deleted: 0 }
  }
  const policy = args.store.getSettings().groupCleanupPolicy ?? getDefaultBotGroupCleanupPolicy()
  if (!policy.autoArchive.enabled && !policy.autoDelete.enabled) {
    return { archived: 0, deleted: 0 }
  }
  if (!args.runtime.getExistingOrchestrationDb?.()) {
    return { archived: 0, deleted: 0 }
  }
  const groups = runtimeBotGroups(args.runtime)
  groups.store.migrateCleanupActivityTimers(args.now)
  const snapshot = groups.store.list()
  let archived = 0
  let deleted = 0
  for (const candidate of snapshot) {
    if (args.signal?.aborted) {
      break
    }
    await settleFinishingGroup(groups, candidate.id).catch(() => undefined)
    const [hasActiveMembers, hasUnansweredQuestions] = await Promise.all([
      hasActiveBotGroupMembers(groups, candidate),
      hasUnansweredBotGroupQuestions(groups, candidate)
    ])
    const decision = evaluateBotGroupCleanup({
      now: args.now,
      policy,
      archivedAt: candidate.archivedAt,
      keepFromCleanup: candidate.keepFromCleanup,
      lastActivityAt: candidate.lastActivityAt,
      archiveTimerResetAt: candidate.archiveTimerResetAt,
      hasUnansweredQuestions,
      hasActiveMembers
    })
    if (decision.action === 'archive') {
      try {
        await groups.archive(candidate.id, args.now)
        archived += 1
      } catch (error) {
        console.warn('[bot-groups] skipped auto-archive for group', candidate.id, error)
      }
      continue
    }
    if (decision.action === 'delete') {
      const record = await runKeyedSerializedOperation(
        groups.queues,
        candidate.id,
        async (): Promise<DeletedBotGroupRecord | null> => {
          let fresh
          try {
            fresh = groups.store.get(candidate.id)
          } catch {
            return null
          }
          const [stillActive, stillHasQuestions] = await Promise.all([
            hasActiveBotGroupMembers(groups, fresh),
            hasUnansweredBotGroupQuestions(groups, fresh)
          ])
          const recheck = evaluateBotGroupCleanup({
            now: args.now,
            policy,
            archivedAt: fresh.archivedAt,
            keepFromCleanup: fresh.keepFromCleanup,
            lastActivityAt: fresh.lastActivityAt,
            archiveTimerResetAt: fresh.archiveTimerResetAt,
            hasUnansweredQuestions: stillHasQuestions,
            hasActiveMembers: stillActive
          })
          if (recheck.action !== 'delete') {
            return null
          }
          let code: DeletedBotGroupRecord['code']
          try {
            code = await readCopyRecord(groups, fresh)
          } catch {
            return null
          }
          // Code that is not merged, not committed or not readable keeps the whole group.
          if (!(await dropSavedGroupCopy(groups, fresh.id))) {
            return null
          }
          const deletedRecord: DeletedBotGroupRecord = {
            id: fresh.id,
            name: fresh.name,
            deletedAt: args.now,
            conclusion: extractBotGroupConclusion(groups.store, fresh),
            ...(code ? { code } : {})
          }
          await deleteBotGroupUnlocked(groups, fresh.id)
          return deletedRecord
        }
      )
      if (record) {
        deleted += 1
        await appendDeletedBotGroupRecord(args.historyDirectory, record).catch((error) =>
          console.warn('[bot-groups] could not record auto-deleted group', record.id, error)
        )
      }
    }
  }
  return { archived, deleted }
}
