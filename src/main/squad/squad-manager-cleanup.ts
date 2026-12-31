// What the manager can say about cleaning up: what went lately, and what waits for its owner. Read only
// when the talk is about it, and never more than words: it is handed no way to delete anything.
import type { BotGroup } from '../../shared/bots/bot-group-schema'
import type { BotGroupCodeLeft } from '../../shared/bots/bot-group-code'
import { readCleanupGroups } from '../bots/bot-group-cleanup-overview'
import { readDeletedBotGroupRecords } from '../bots/bot-group-deleted-records'
import { runtimeBotGroups } from '../bots/bot-group-runtime'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { readWorkspaceCleanupRunHistory } from '../workspaces/cleanup/workspace-cleanup-run-history'

const ABOUT_CLEANUP =
  /清理|归档|删|恢复|合并|分支|工作树|\b(?:clean|archiv|delet|restor|merg|branch|worktree)/i
const LATELY_MS = 30 * 24 * 60 * 60 * 1000
const MAX_LISTED = 20

export type SquadManagerCleanup = {
  deletedGroups: { name: string; at: number; conclusion: string | null }[]
  deletedWorkspaces: { name: string; at: number }[]
  /** Archived groups that are not deleted by themselves, and why. */
  needsOwner: { group: string; why: string }[]
}

export const isAboutCleanup = (talk: string): boolean => ABOUT_CLEANUP.test(talk)

function whyKept(code: BotGroupCodeLeft, waitsForOwner: boolean): string {
  const parts =
    code.state === 'unsaved'
      ? [
          code.unmerged > 0 ? `${code.unmerged} 个提交没合并` : '',
          code.uncommitted > 0 ? `${code.uncommitted} 个文件没提交` : '',
          code.localFiles > 0 ? `${code.localFiles} 个本地文件只在那里有` : ''
        ]
      : [code.state === 'unknown' ? '读不到代码状态' : '']
  return [...parts, waitsForOwner ? '有问题等回答' : ''].filter(Boolean).join('，')
}

export async function readSquadManagerCleanup(
  runtime: OrcaRuntimeService,
  groups: readonly BotGroup[],
  now = Date.now()
): Promise<SquadManagerCleanup> {
  const directory = runtime.requireStore().getProfileStorageDirectory?.()
  const archived = groups.filter((group) => group.archivedAt)
  const [records, runs, left] = await Promise.all([
    directory ? readDeletedBotGroupRecords(directory) : [],
    directory ? readWorkspaceCleanupRunHistory(directory) : [],
    readCleanupGroups(
      runtimeBotGroups(runtime),
      archived.map(({ id }) => id)
    )
  ])
  const names = new Map(archived.map(({ id, name }) => [id, name]))
  return {
    deletedGroups: records
      .filter(({ deletedAt }) => now - deletedAt < LATELY_MS)
      .slice(0, MAX_LISTED)
      .map(({ name, deletedAt, conclusion }) => ({ name, at: deletedAt, conclusion })),
    deletedWorkspaces: runs
      .filter(({ finishedAt }) => now - finishedAt < LATELY_MS)
      .flatMap(({ rows, finishedAt }) =>
        rows
          .filter(({ outcome }) => outcome === 'removed')
          .map(({ displayName }) => ({ name: displayName, at: finishedAt }))
      )
      .slice(0, MAX_LISTED),
    needsOwner: left.flatMap(({ groupId, code, waitsForOwner }) => {
      const why = whyKept(code, waitsForOwner)
      return why ? [{ group: names.get(groupId) ?? groupId, why }] : []
    })
  }
}
