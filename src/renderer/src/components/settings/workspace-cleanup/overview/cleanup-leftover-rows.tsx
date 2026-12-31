import { useTranslate, type Translate } from '@/i18n/use-translate'
import { uiDateTimeFormat } from '@/i18n/ui-intl-formatters'
import { checkoutLeftText } from '@/components/bots/code/code-left-text'
import { runWorktreeDelete } from '@/components/sidebar/workspace-actions/deletion/delete-worktree-flow'
import { revealInFileManager } from '@/lib/files/os-open/reveal-in-file-manager'
import { relativePathInsideRoot } from '../../../../../../shared/file-access/cross-platform-path'
import type { Repo } from '../../../../../../shared/repository/repo-types'
import {
  LOCAL_EXECUTION_HOST_ID,
  type ExecutionHostId
} from '../../../../../../shared/execution-host/execution-host'
import type {
  CleanupBranch,
  CleanupCopy,
  CleanupTool,
  CleanupWorktree
} from '../../../../../../shared/squad/cleanup-overview'
import type { Worktree } from '../../../../../../shared/worktree/types'
import { CleanupAction, CleanupRow } from './cleanup-row'
import type { PendingWork } from './use-pending-work'
import type { LeftoverRemoval } from './use-leftover-removal'

type LeftoverRowProps = {
  repo: Repo
  hostId: ExecutionHostId
  pending: PendingWork
  removal: LeftoverRemoval
  /** Reads the project again. */
  onChanged: () => Promise<void>
}

const DAY: Intl.DateTimeFormatOptions = { year: 'numeric', month: 'short', day: 'numeric' }

/** Inside its project, the part that tells it from the others; elsewhere the whole path. */
const shownPath = (path: string, repo: Repo): string =>
  relativePathInsideRoot(repo.path, path) ?? path

function OpenFolder({
  path,
  name,
  hostId
}: {
  path: string
  name: string
  hostId: ExecutionHostId
}): React.JSX.Element | null {
  const t = useTranslate()
  // Another computer's folder can't be opened here.
  return hostId === LOCAL_EXECUTION_HOST_ID ? (
    <CleanupAction
      label={t('cleanupPage.openFolder', 'Open folder')}
      name={name}
      onClick={() => void revealInFileManager(path, hostId)}
    />
  ) : null
}

export function LeftCopyRow({
  copy,
  repo,
  hostId,
  pending,
  removal,
  onChanged
}: LeftoverRowProps & { copy: CleanupCopy }): React.JSX.Element {
  const t = useTranslate()
  const key = `copy:${repo.id}:${copy.path}`
  const busy = pending.isPending(key)
  const act = (work: () => Promise<void>): void =>
    pending.run(key, async () => {
      await work()
      await onChanged()
    })
  const canMerge =
    copy.unmerged !== null &&
    copy.unmerged > 0 &&
    copy.checkout.state === 'read' &&
    copy.checkout.uncommitted === 0
  return (
    <CleanupRow
      name={copy.branch}
      busy={busy}
      kind={t('cleanupPage.leftCopy', 'Bot’s copy · {{project}}', { project: repo.displayName })}
      reason={
        checkoutLeftText(copy.checkout, copy.unmerged, t) ||
        t('cleanupPage.allIn', 'All in {{target}}', { target: copy.target })
      }
      path={shownPath(copy.path, repo)}
      actions={
        <>
          {canMerge ? (
            <CleanupAction
              label={t('cleanupPage.merge.action', 'Merge')}
              name={copy.branch}
              tone="main"
              disabled={busy}
              onClick={() => act(() => removal.mergeCopy(copy))}
            />
          ) : null}
          <OpenFolder path={copy.path} name={copy.branch} hostId={hostId} />
          <CleanupAction
            label={t('cleanupPage.delete', 'Delete')}
            name={copy.branch}
            tone="delete"
            disabled={busy}
            onClick={() => act(() => removal.removeCopy(copy))}
          />
        </>
      }
    />
  )
}

function toolName(tool: CleanupTool, t: Translate): string {
  switch (tool) {
    case 'claude':
      return 'Claude Code'
    case 'codex':
      return 'Codex'
    case 'cursor':
      return 'Cursor'
    case 'gsd':
      return 'GSD'
    case 'other':
      return t('cleanupPage.otherTool', 'Another tool')
  }
}

function mergedText(unmerged: number | null, target: string | null, t: Translate): string {
  return unmerged === null
    ? t('cleanupPage.mergeUnknown', 'Can’t tell whether it is merged')
    : unmerged === 0
      ? t('cleanupPage.allIn', 'All in {{target}}', { target })
      : t('bots.groups.deleteCodeUnmerged', '{{count}} commits not merged', {
          count: unmerged,
          defaultValue_one: '{{count}} commit not merged'
        })
}

export function ToolWorktreeRow({
  worktree,
  target,
  workspace,
  repo,
  hostId,
  pending,
  removal,
  onChanged
}: LeftoverRowProps & {
  worktree: CleanupWorktree
  target: string | null
  /** Its row in the sidebar, when it has one: it is deleted as that. */
  workspace: Worktree | null
}): React.JSX.Element {
  const t = useTranslate()
  const key = `worktree:${repo.id}:${worktree.path}`
  const busy = pending.isPending(key)
  const tool = toolName(worktree.tool, t)
  const name = worktree.branch ?? t('cleanupPage.noBranch', 'On no branch')
  const files = checkoutLeftText(worktree.checkout, 0, t)
  const canDelete = !worktree.locked && (!worktree.listed || workspace !== null)
  return (
    <CleanupRow
      name={name}
      busy={busy}
      kind={`${tool} · ${repo.displayName}`}
      reason={[
        mergedText(worktree.unmerged, target, t),
        files || t('cleanupPage.noFiles', 'No files left behind'),
        worktree.locked ? t('cleanupPage.locked', 'Locked by the tool that made it') : null
      ]
        .filter(Boolean)
        .join(' · ')}
      path={shownPath(worktree.path, repo)}
      actions={
        <>
          <OpenFolder path={worktree.path} name={name} hostId={hostId} />
          {canDelete ? (
            <CleanupAction
              label={t('cleanupPage.delete', 'Delete')}
              name={name}
              tone="delete"
              disabled={busy}
              onClick={() =>
                workspace
                  ? runWorktreeDelete(workspace.id, { expectedHostId: hostId })
                  : pending.run(key, async () => {
                      await removal.removeWorktree(worktree, tool)
                      await onChanged()
                    })
              }
            />
          ) : null}
        </>
      }
    />
  )
}

export function LooseBranchRow({
  branch,
  target,
  repo,
  pending,
  removal,
  onChanged
}: LeftoverRowProps & { branch: CleanupBranch; target: string | null }): React.JSX.Element {
  const t = useTranslate()
  const key = `branch:${repo.id}:${branch.name}`
  const busy = pending.isPending(key)
  const lastCommit = t('cleanupPage.lastCommit', 'Last commit {{date}}', {
    date: uiDateTimeFormat(DAY).format(branch.committedAt)
  })
  return (
    <CleanupRow
      name={branch.name}
      busy={busy}
      kind={repo.displayName}
      reason={[
        mergedText(branch.unmerged, target, t),
        lastCommit,
        branch.longLived ? t('cleanupPage.longLived', 'The project keeps it') : null
      ]
        .filter(Boolean)
        .join(' · ')}
      details={{
        label: t('cleanupPage.view', 'View'),
        content: (
          <ul className="space-y-0.5 text-xs text-muted-foreground">
            {[...new Set(branch.subjects)].map((subject) => (
              <li key={subject} className="[overflow-wrap:anywhere]">
                {subject}
              </li>
            ))}
          </ul>
        )
      }}
      actions={
        branch.longLived ? null : (
          <CleanupAction
            label={t('cleanupPage.delete', 'Delete')}
            name={branch.name}
            tone="delete"
            disabled={busy}
            onClick={() =>
              pending.run(key, async () => {
                await removal.removeBranch(branch)
                await onChanged()
              })
            }
          />
        )
      }
    />
  )
}
