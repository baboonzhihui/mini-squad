// A group's Files and Changes: the ordinary panels, on the code the group works in, under a line that
// says whose code that is.
import { useMemo } from 'react'
import { FolderGit2, GitBranch, TriangleAlert } from 'lucide-react'
import { useAppStore } from '@/store'
import { lazyWithRetry as lazy } from '@/app-shell/startup/lazy-with-retry'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { useSourceControlWatchConsumer } from '@/components/editor/external-changes/watching/source-control-watch-consumers'
import { attachedWorktreeOwnerKey } from '@/components/right-sidebar/folder-workspaces/folder-workspace-attached-worktrees'
import { ExplorerScopeProvider } from '@/components/right-sidebar/file-explorer/navigation/explorer-scope'
import { SourceControlScopeProvider } from '@/components/right-sidebar/source-control/panel/worktree-scope'
import { useWorktreeGitStatusObservation } from '@/components/right-sidebar/source-control/sync/use-worktree-git-status-observation'
import { sourceControlFileWatchRuntimeEnvironmentId } from '@/components/right-sidebar/source-control/sync/worktree-git-owner-target'
import type { BotGroup } from '../../../../../shared/bots/bot-group'
import type { BotGroupCopySetup } from '../../../../../shared/bots/bot-group-code'
import { getWorktreeGitIdentityDisplay } from '../../../../../shared/worktree/row-display/git-identity-display'
import { useBotGroupCode, type BotGroupCodeView } from './use-bot-group-code'

const FileExplorer = lazy(
  () => import('@/components/right-sidebar/file-explorer/panel/FileExplorer')
)
const SourceControl = lazy(
  () => import('@/components/right-sidebar/source-control/panel/SourceControl')
)

export type BotGroupCodeTab = 'explorer' | 'source-control'

export function BotGroupCodePanel({
  group,
  tab
}: {
  group: BotGroup
  tab: BotGroupCodeTab
}): React.JSX.Element {
  const t = useTranslate()
  const code = useBotGroupCode(group)
  if (!code || code.reading) {
    return (
      <div className="flex flex-1 items-center justify-center px-4 text-center text-xs text-muted-foreground">
        {t('bots.groups.code.reading', 'Reading this group’s code…')}
      </div>
    )
  }
  return (
    <div
      className="flex min-h-0 flex-1 flex-col"
      data-bot-group-code={code.copy ? 'own' : 'shared'}
    >
      <CodeSourceLine code={code} />
      {tab === 'explorer' ? <GroupFiles code={code} /> : <GroupChanges code={code} />}
    </div>
  )
}

function GroupFiles({ code: { owner } }: { code: BotGroupCodeView }): React.JSX.Element {
  const { worktreeId, placementWorkspaceId } = owner
  const scope = useMemo(
    () => ({ worktreeId, placementWorkspaceId }),
    [worktreeId, placementWorkspaceId]
  )
  return (
    <ExplorerScopeProvider value={scope}>
      <FileExplorer />
    </ExplorerScopeProvider>
  )
}

function GroupChanges({ code }: { code: BotGroupCodeView }): React.JSX.Element {
  return (
    <SourceControlScopeProvider key={code.owner.worktreeId} owner={code.owner}>
      <div className="scrollbar-sleek flex min-h-0 flex-1 flex-col overflow-y-auto">
        <SourceControl />
      </div>
    </SourceControlScopeProvider>
  )
}

/** Keeps the group's changes read while its page shows, whichever tab is open: the count on Changes
 *  comes from here, since the page's own reader looks at the group's empty folder. */
export function BotGroupCodeStatus({ group }: { group: BotGroup }): React.JSX.Element | null {
  const code = useBotGroupCode(group)
  return code?.isGit && !code.reading ? <CodeStatus owner={code.owner} /> : null
}

function CodeStatus({ owner }: Pick<BotGroupCodeView, 'owner'>): null {
  useWorktreeGitStatusObservation(owner, { enabled: true })
  const huge = useAppStore((state) => state.gitStatusHugeByWorktree[owner.worktreeId])
  const connected = useAppStore(
    (state) =>
      !owner.repo.connectionId ||
      state.sshConnectionStates.get(owner.repo.connectionId)?.status === 'connected'
  )
  const runtimeEnvironmentId = useAppStore((state) =>
    sourceControlFileWatchRuntimeEnvironmentId(state, owner)
  )
  useSourceControlWatchConsumer(
    attachedWorktreeOwnerKey(owner),
    connected && !huge && runtimeEnvironmentId !== undefined
      ? {
          worktreeId: owner.worktreeId,
          worktreePath: owner.worktree.path,
          connectionId: owner.repo.connectionId ?? undefined,
          runtimeEnvironmentId
        }
      : null
  )
  return null
}

function setupLine({ state }: BotGroupCopySetup, t: Translate): string | null {
  switch (state) {
    case 'preparing':
    case 'running':
      return t('bots.groups.code.installing', 'Installing the project’s dependencies…')
    case 'failed':
      return t('bots.groups.code.installFailed', 'The project’s setup script failed here.')
    case 'skipped':
      return t(
        'bots.groups.code.installSkipped',
        'The project’s setup script was not run: it has not been approved.'
      )
    case 'none':
    case 'ready':
      return null
  }
}

function CodeSourceLine({ code }: { code: BotGroupCodeView }): React.JSX.Element {
  const t = useTranslate()
  const { copy, owner } = code
  const identity = getWorktreeGitIdentityDisplay(owner.worktree)
  const branch = identity?.kind === 'branch' ? identity.branchName : null
  const setup = copy ? setupLine(copy.setup, t) : null
  return (
    <div className="flex shrink-0 flex-col gap-1 border-b border-border px-3 py-2 text-xs">
      <Tooltip>
        <TooltipTrigger asChild>
          <div className="flex min-w-0 items-center gap-1.5">
            <FolderGit2 className="size-3.5 shrink-0 text-muted-foreground" />
            <span className="min-w-0 truncate font-medium text-foreground">
              {copy
                ? t('bots.groups.code.own', 'This group’s own copy')
                : t('bots.groups.code.shared', 'Project folder · shared with other groups')}
            </span>
          </div>
        </TooltipTrigger>
        <TooltipContent side="bottom" align="start" className="max-w-96 break-all">
          {owner.worktree.path}
        </TooltipContent>
      </Tooltip>
      {branch ? (
        <div className="flex min-w-0 items-center gap-1.5 text-muted-foreground">
          <GitBranch className="size-3.5 shrink-0" />
          <span className="min-w-0 truncate">
            {copy
              ? t('bots.groups.code.mergesInto', '{{branch}} → merges into {{target}}', {
                  branch,
                  target: copy.target
                })
              : branch}
          </span>
        </div>
      ) : null}
      {setup ? <div className="text-muted-foreground">{setup}</div> : null}
      {copy?.leftBehind ? (
        <div className="flex items-start gap-1.5 text-status-warning-text">
          <TriangleAlert className="mt-0.5 size-3.5 shrink-0" />
          <span>
            {t(
              'bots.groups.code.leftBehind',
              '{{count}} uncommitted files in the project folder are not in this copy.',
              {
                count: copy.leftBehind,
                defaultValue_one:
                  '{{count}} uncommitted file in the project folder is not in this copy.'
              }
            )}
          </span>
        </div>
      ) : null}
    </div>
  )
}
