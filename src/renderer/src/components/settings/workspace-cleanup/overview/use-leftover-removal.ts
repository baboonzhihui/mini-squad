import { toast } from 'sonner'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { checkoutLeftText } from '@/components/bots/code/code-left-text'
import { reportMerge } from '@/components/bots/code/group-merge'
import { useConfirmationDialog } from '@/components/dismiss/confirmation/confirmation-dialog-context'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { errorMessage } from '../../../../../../shared/errors/error-message'
import type { RuntimeClientTarget } from '../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import {
  isLongLivedBranchName,
  type CleanupBranch,
  type CleanupCheckout,
  type CleanupCopy,
  type CleanupMergeOutcome,
  type CleanupProject,
  type CleanupRemoval,
  type CleanupWorktree
} from '../../../../../../shared/squad/cleanup-overview'

/** It waits its turn behind the project's merges. */
const REMOVE_TIMEOUT_MS = 5 * 60_000

const isClean = (checkout: CleanupCheckout): boolean =>
  checkout.state === 'read' && checkout.uncommitted === 0 && checkout.localFiles === 0

function refusalText(removal: Extract<CleanupRemoval, { removed: false }>, t: Translate): string {
  switch (removal.reason) {
    case 'gone':
      return t('cleanupPage.refused.gone', 'It is already gone.')
    case 'changed':
      return t(
        'cleanupPage.refused.changed',
        'There is more in it now than when you looked. Check it again.'
      )
    case 'unsaved':
      return t('cleanupPage.refused.unsaved', 'It holds work that is found nowhere else.')
    case 'in-use':
      return t('cleanupPage.refused.inUse', 'A worktree is using it.')
    case 'long-lived':
      return t('cleanupPage.refused.longLived', 'It is a branch the project keeps.')
    case 'locked':
      return t('cleanupPage.refused.locked', 'The tool that made it has locked it.')
    case 'failed':
      return removal.detail ?? t('cleanupPage.refused.failed', 'Git reported an error.')
  }
}

export type LeftoverRemoval = {
  mergeCopy: (copy: CleanupCopy) => Promise<void>
  removeCopy: (copy: CleanupCopy) => Promise<void>
  removeWorktree: (worktree: CleanupWorktree, toolName: string) => Promise<void>
  removeBranch: (branch: CleanupBranch) => Promise<void>
  removeMergedBranches: (branches: readonly CleanupBranch[]) => Promise<void>
}

/** Asks its owner, then removes one thing a project still holds. Says so when nothing was removed. */
export function useLeftoverRemoval(
  owner: RuntimeClientTarget,
  { repoId, target }: Pick<CleanupProject, 'repoId' | 'target'>
): LeftoverRemoval {
  const t = useTranslate()
  const confirm = useConfirmationDialog()
  const irreversible = t('cleanupPage.irreversible', 'This can’t be undone.')

  const remove = async (method: string, params: object): Promise<CleanupRemoval> =>
    callRuntimeRpc<{ removal: CleanupRemoval }>(
      owner,
      method,
      { repoId, ...params },
      { timeoutMs: REMOVE_TIMEOUT_MS }
    ).then(
      ({ removal }) => removal,
      (error: unknown) => ({ removed: false, reason: 'failed', detail: errorMessage(error) })
    )

  const report = (name: string, removal: CleanupRemoval): void => {
    if (!removal.removed) {
      toast.error(t('cleanupPage.notDeletedName', '{{name}} was not deleted', { name }), {
        description: refusalText(removal, t)
      })
    } else if (removal.keptBranch) {
      toast.success(t('cleanupPage.deletedName', 'Deleted {{name}}', { name }), {
        description: t('cleanupPage.branchKept', 'Its commits stay on branch {{branch}}.', {
          branch: removal.keptBranch
        })
      })
    }
  }

  const branchFate = ({ branch, unmerged, onlyHere }: CleanupWorktree): string | null => {
    if (!branch) {
      return onlyHere > 0
        ? t(
            'cleanupPage.detachedKept',
            '{{count}} commits are on no branch. They are kept on a new one.',
            {
              count: onlyHere,
              defaultValue_one: '{{count}} commit is on no branch. It is kept on a new one.'
            }
          )
        : null
    }
    return unmerged === 0 && !isLongLivedBranchName(branch) && branch !== target
      ? t('cleanupPage.branchGoes', 'Branch {{branch}} is all merged and is deleted with it.', {
          branch
        })
      : t('cleanupPage.branchStays', 'Branch {{branch}} and its commits are kept.', { branch })
  }

  return {
    mergeCopy: async (copy) => {
      try {
        const { outcome } = await callRuntimeRpc<{ outcome: CleanupMergeOutcome }>(
          owner,
          'squad.cleanup.mergeCopy',
          { repoId, path: copy.path, head: copy.head },
          { timeoutMs: REMOVE_TIMEOUT_MS }
        )
        reportMerge(outcome, copy.target, t)
      } catch (error) {
        toast.error(t('cleanupPage.merge.failed', 'Not merged'), {
          description: errorMessage(error)
        })
      }
    },
    removeCopy: async (copy) => {
      const lost = checkoutLeftText(copy.checkout, copy.unmerged, t)
      const agreed = await confirm({
        title: t('cleanupPage.deleteCopyTitle', 'Delete this copy and its branch?'),
        description: [
          copy.path,
          lost ? t('cleanupPage.loses', 'You lose: {{what}}.', { what: lost }) : null,
          irreversible
        ]
          .filter(Boolean)
          .join('\n'),
        confirmLabel: t('cleanupPage.delete', 'Delete'),
        confirmVariant: 'destructive'
      })
      if (agreed) {
        const seen = { head: copy.head, checkout: copy.checkout }
        report(copy.branch, await remove('squad.cleanup.removeCopy', { path: copy.path, seen }))
      }
    },
    removeWorktree: async (worktree, toolName) => {
      const { path, head, checkout } = worktree
      const clean = isClean(checkout)
      const lost = checkoutLeftText(checkout, 0, t)
      const agreed = await confirm({
        title: clean
          ? t('cleanupPage.deleteWorktreeTitle', 'Delete this worktree?')
          : t('cleanupPage.deleteDirtyWorktreeTitle', 'Delete files that are only here?'),
        description: [
          path,
          clean
            ? t('cleanupPage.worktreeClean', 'Everything in it is committed.')
            : t('cleanupPage.loses', 'You lose: {{what}}.', { what: lost }),
          branchFate(worktree),
          t(
            'cleanupPage.toolStillUses',
            'If {{tool}} still works in it, that chat loses its folder.',
            { tool: toolName }
          ),
          irreversible
        ]
          .filter(Boolean)
          .join('\n'),
        confirmLabel: t('cleanupPage.delete', 'Delete'),
        confirmVariant: 'destructive'
      })
      if (agreed) {
        const params = { path, seen: { head, checkout }, discard: !clean }
        report(worktree.branch ?? path, await remove('squad.cleanup.removeWorktree', params))
      }
    },
    removeBranch: async ({ name, head, unmerged, onlyHere }) => {
      const merged = unmerged === 0
      const agreed = await confirm({
        title: merged
          ? t('cleanupPage.deleteBranchTitle', 'Delete branch {{branch}}?', { branch: name })
          : t('cleanupPage.deleteUnmergedBranchTitle', 'Delete a branch that is not merged?'),
        description: merged
          ? t('cleanupPage.branchMerged', 'Everything in it is already in {{target}}.', { target })
          : [
              name,
              unmerged === null
                ? t(
                    'cleanupPage.branchUnknown',
                    'Squad can’t tell whether it is merged. It may hold work found nowhere else.'
                  )
                : t('cleanupPage.branchNotIn', '{{count}} commits are not in {{target}}.', {
                    count: unmerged,
                    target,
                    defaultValue_one: '{{count}} commit is not in {{target}}.'
                  }),
              onlyHere > 0
                ? t(
                    'cleanupPage.branchOnlyHere',
                    '{{count}} of them are on no other branch. You lose them.',
                    {
                      count: onlyHere,
                      defaultValue_one: '{{count}} of them is on no other branch. You lose it.'
                    }
                  )
                : unmerged
                  ? t('cleanupPage.branchElsewhere', 'Another branch still has them.')
                  : null,
              irreversible
            ]
              .filter(Boolean)
              .join('\n'),
        confirmLabel: merged
          ? t('cleanupPage.delete', 'Delete')
          : t('cleanupPage.deleteAnyway', 'Delete anyway'),
        confirmVariant: 'destructive'
      })
      if (agreed) {
        const params = { name, head, discard: !merged }
        report(name, await remove('squad.cleanup.removeBranch', params))
      }
    },
    removeMergedBranches: async (branches) => {
      const agreed = await confirm({
        title: t('cleanupPage.deleteMergedTitle', 'Delete {{count}} merged branches?', {
          count: branches.length,
          defaultValue_one: 'Delete {{count}} merged branch?'
        }),
        description: [
          t('cleanupPage.allMerged', 'Everything in them is already in {{target}}.', { target }),
          ...branches.map(({ name }) => name)
        ].join('\n'),
        descriptionClassName: 'max-h-60 overflow-y-auto scrollbar-sleek',
        confirmLabel: t('cleanupPage.delete', 'Delete'),
        confirmVariant: 'destructive'
      })
      for (const { name, head } of agreed ? branches : []) {
        report(name, await remove('squad.cleanup.removeBranch', { name, head, discard: false }))
      }
    }
  }
}
