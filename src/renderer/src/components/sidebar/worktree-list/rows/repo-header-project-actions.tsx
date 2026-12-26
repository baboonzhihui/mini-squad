import { useTranslation } from 'react-i18next'
import React, { useState } from 'react'
import { Ellipsis, Plus, Users, Terminal } from 'lucide-react'
import { lazyWithRetry } from '@/app-shell/startup/lazy-with-retry'
import { useLatchedOpen } from '@/app-shell/root-surfaces/use-latched-open'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem
} from '@/components/ui/dropdown-menu'
import { useRepoSshGate } from '@/lib/workspace/catalog/use-repo-ssh-gate'
import { getRepoHeaderCreateState } from './repo-header-create-state'
import { stopRepoHeaderMenuEvent } from './header-event-guards'
import { useTranslate } from '@/i18n/use-translate'
import { openNewProjectGroupDialog } from '@/components/bots/new-project-group-dialog'
import type {
  Repo,
  WorktreeVisibilityDefaults
} from '../../../../../../shared/repository/repo-types'
import { useProjectIdByRepoId } from '../listing/use-project-bot-group-rows'
import { REPO_HEADER_ACTION_BUTTON_CLASS } from './repo-header-action-button-class'
import {
  handleRepoHeaderActionPointerDown,
  stopRepoHeaderKeyboardToggle
} from './header-event-guards'

const LazyRepoHeaderProjectActionsMenuContent = lazyWithRetry(
  () =>
    import('./RepoHeaderProjectActionsMenuContent').then((module) => ({
      default: module.RepoHeaderProjectActionsMenuContent
    })),
  { reloadKey: 'repo-header-project-actions-menu-content' }
)

export type RepoHeaderProjectActions = {
  getWorktreeVisibilityDefaults: (repo: Repo) => WorktreeVisibilityDefaults | undefined
  onOpenRepoSettings: (projectId: string, sectionId?: string) => void
  onOpenWorktreeVisibility: (repo: Repo) => void
  onCreateGroupFromRepo: (repo: Repo) => void
  onMoveProjectToGroup: (repo: Repo, groupId: string) => void
  onRemoveProjectFromGroup: (repo: Repo) => void
  onRemoveProject: (repo: Repo) => void
  /** `pinHost`: the header's rows all sit on its repo's host; `hostLocalized`: header is scoped under a host section. */
  onCreateForRepo: (repo: Repo, options: { pinHost: boolean; hostLocalized?: boolean }) => void
}

// Memoized: the sidebar re-renders every header row when the active workspace changes.
export const RepoHeaderProjectActionsMenu = React.memo(function RepoHeaderProjectActionsMenu({
  repo,
  hostRepos,
  label,
  actions
}: {
  repo: Repo
  /** A header spanning hosts: every copy it shows, which Hide hides together. */
  hostRepos?: ReadonlyMap<string, Repo>
  label: string
  actions: RepoHeaderProjectActions
}): React.JSX.Element {
  const t = useTranslate()
  // Memoized: subscribe so a language change still repaints its labels.
  useTranslation()
  const [open, setOpen] = useState(false)
  const hasOpened = useLatchedOpen(open)
  return (
    <DropdownMenu modal={false} open={open} onOpenChange={setOpen}>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              className={REPO_HEADER_ACTION_BUTTON_CLASS}
              data-repo-header-action=""
              aria-label={t(
                'auto.components.sidebar.WorktreeList.609633a9e6',
                'Project actions for {{value0}}',
                { value0: label }
              )}
              onClick={(event) => event.stopPropagation()}
              onKeyDown={stopRepoHeaderKeyboardToggle}
              onPointerDown={handleRepoHeaderActionPointerDown}
            >
              <Ellipsis className="size-3.5" />
            </Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent side="bottom" sideOffset={6}>
          {t('auto.components.sidebar.WorktreeList.2ef41bf9a7', 'Project actions')}
        </TooltipContent>
      </Tooltip>
      {hasOpened ? (
        <React.Suspense fallback={null}>
          <LazyRepoHeaderProjectActionsMenuContent
            key={`${repo.executionHostId ?? 'local'}:${repo.connectionId ?? ''}`}
            repo={repo}
            hostRepos={hostRepos}
            label={label}
            actions={actions}
          />
        </React.Suspense>
      ) : null}
    </DropdownMenu>
  )
})

export function RepoHeaderCreateMenu({
  repo,
  label,
  actions,
  pinHost,
  hostLocalized
}: {
  repo: Repo
  label: string
  actions: RepoHeaderProjectActions
  pinHost: boolean
  hostLocalized: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const projectIdByRepoId = useProjectIdByRepoId()
  const sshGate = useRepoSshGate(repo)
  const createState = getRepoHeaderCreateState({ repo, label, sshGate }, t)
  const createLabel = t('bots.groups.createInProject', 'Create in {{name}}', { name: label })
  return (
    <DropdownMenu modal={false}>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              className={REPO_HEADER_ACTION_BUTTON_CLASS}
              data-repo-header-action=""
              data-contextual-tour-target="workspace-create-control"
              aria-label={createLabel}
              onKeyDown={stopRepoHeaderKeyboardToggle}
              onPointerDown={handleRepoHeaderActionPointerDown}
              onClick={stopRepoHeaderMenuEvent}
            >
              <Plus className="size-3.5" />
            </Button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent side="bottom" sideOffset={6}>
          {createLabel}
        </TooltipContent>
      </Tooltip>
      <DropdownMenuContent
        align="end"
        sideOffset={6}
        onPointerDown={stopRepoHeaderMenuEvent}
        onMouseDown={stopRepoHeaderMenuEvent}
        onPointerUp={stopRepoHeaderMenuEvent}
        onMouseUp={stopRepoHeaderMenuEvent}
        onClick={stopRepoHeaderMenuEvent}
        onKeyDown={stopRepoHeaderMenuEvent}
      >
        <DropdownMenuItem
          onSelect={() => openNewProjectGroupDialog(projectIdByRepoId.get(repo.id) ?? repo.id)}
        >
          <Users className="size-3.5" />
          {t('bots.groups.newGroup', 'New group')}
        </DropdownMenuItem>
        <DropdownMenuItem
          disabled={createState.disabled}
          title={createState.disabled ? createState.tooltip : undefined}
          onSelect={() => actions.onCreateForRepo(repo, { pinHost, hostLocalized })}
        >
          <Terminal className="size-3.5" />
          {t('auto.components.sidebar.repoHeaderProjectActions.newWorkspace', 'New workspace')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
