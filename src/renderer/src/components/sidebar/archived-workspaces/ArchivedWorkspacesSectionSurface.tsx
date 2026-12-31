import React, { Suspense, useId, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Archive, ChevronRight, Folder } from 'lucide-react'
import { toast } from 'sonner'
import { useShallow } from 'zustand/react/shallow'
import { lazyWithRetry as lazy } from '@/app-shell/startup/lazy-with-retry'
import { useAppStore } from '@/store'
import {
  selectFolderWorkspaces,
  selectWorktreesByRepo
} from '@/store/workspaces/catalog/workspace-record-fields'
import { useTranslate } from '@/i18n/use-translate'
import { useBotGroups } from '@/lib/bot-group-list'
import { useNow } from '@/lib/window-activity/use-now'
import { Collapse } from '@/components/ui/collapse'
import { Button } from '@/components/ui/button'
import { RepoMark } from '@/components/repo/RepoMark'
import { cn } from '@/lib/class-names'
import { selectExecutionHostDisplayLabel } from '@/runtime/hosts/display/execution-host-display-label'
import { DEFAULT_BOT_GROUP_CLEANUP_POLICY } from '@/lib/bot-group-cleanup'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../../shared/execution-host/execution-host'
import { selectArchivedSidebarItems, type ArchivedWorkspaceItem } from './archived-workspace-list'
import { setWorkspacesArchived } from './set-workspace-archived'

const ArchivedBotGroupRow = lazy(() => import('./ArchivedBotGroupRow'))

const ArchivedWorkspacesSectionSurface = React.memo(function ArchivedWorkspacesSectionSurface() {
  const t = useTranslate()
  // Own language subscription: this memo boundary would otherwise keep the boot language.
  useTranslation()
  const listId = useId()
  const repos = useAppStore((state) => state.repos)
  const worktreesByRepo = useAppStore(selectWorktreesByRepo)
  const folderWorkspaces = useAppStore(selectFolderWorkspaces)
  const projectGroups = useAppStore((state) => state.projectGroups)
  const botGroups = useBotGroups()
  const cleanupPolicy = useAppStore(
    (state) => state.settings?.groupCleanupPolicy ?? DEFAULT_BOT_GROUP_CLEANUP_POLICY
  )
  const archivedItems = useMemo(
    () =>
      selectArchivedSidebarItems({
        repos,
        worktreesByRepo,
        folderWorkspaces,
        projectGroups,
        botGroups
      }),
    [repos, worktreesByRepo, folderWorkspaces, projectGroups, botGroups]
  )
  const [expanded, setExpanded] = useState(false)
  const now = useNow(60_000)
  const [pendingKeys, setPendingKeys] = useState<ReadonlySet<string>>(new Set())
  // Skip host label lookups while collapsed so unrelated store writes do not recompute them.
  const hostLabels = useAppStore(
    useShallow((state) =>
      expanded && archivedItems.some((item) => item.hostId !== LOCAL_EXECUTION_HOST_ID)
        ? archivedItems.map((item) => selectExecutionHostDisplayLabel(state, item.hostId))
        : null
    )
  )
  if (archivedItems.length === 0) {
    return null
  }

  const withPending = async (key: string, work: () => Promise<unknown>): Promise<void> => {
    setPendingKeys((previous) => new Set(previous).add(key))
    await Promise.resolve()
      .then(work)
      .finally(() => {
        setPendingKeys((previous) => {
          const next = new Set(previous)
          next.delete(key)
          return next
        })
      })
  }

  const restoreWorkspace = (item: ArchivedWorkspaceItem & { key: string }): Promise<void> =>
    withPending(item.key, () =>
      setWorkspacesArchived(
        [
          {
            id: item.workspaceId,
            hostId: item.hostId,
            name: item.name,
            repoId: item.repoId,
            isDefaultBranch: item.isDefaultBranch
          }
        ],
        false
      )
    )

  const runGroupAction = (key: string, work: () => Promise<unknown>): Promise<void> =>
    withPending(key, async () => {
      try {
        await work()
      } catch (error) {
        toast.error(error instanceof Error ? error.message : String(error))
      }
    })

  return (
    <section
      data-testid="archived-workspaces"
      className="max-h-[40%] shrink-0 overflow-y-auto border-t border-worktree-sidebar-border px-2 py-1 scrollbar-sleek"
    >
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls={listId}
        onClick={() => setExpanded((value) => !value)}
        className="flex h-7 w-full min-w-0 items-center gap-1.5 rounded-md px-1.5 text-left text-[11px] leading-none text-muted-foreground transition-colors hover:bg-worktree-sidebar-accent hover:text-worktree-sidebar-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-worktree-sidebar-ring"
      >
        <Archive className="size-3 shrink-0" aria-hidden="true" />
        <span className="min-w-0 truncate">
          {t('sidebar.archivedWorkspaces.sectionTitle', 'Archived ({{count}})', {
            count: archivedItems.length
          })}
        </span>
        <ChevronRight
          className={cn(
            'size-3 shrink-0 transition-transform motion-reduce:transition-none',
            expanded && 'rotate-90'
          )}
          aria-hidden="true"
        />
      </button>
      <Collapse open={expanded} keepMounted id={listId}>
        <ul
          className="flex flex-col pb-1"
          aria-label={t('sidebar.archivedWorkspaces.listLabel', 'Archived workspaces')}
        >
          {archivedItems.map((item, index) => {
            const hostLabel = hostLabels?.[index]
            if (item.kind === 'group') {
              return (
                <Suspense key={item.key} fallback={null}>
                  <ArchivedBotGroupRow
                    item={item}
                    hostLabel={hostLabel}
                    cleanupPolicy={cleanupPolicy}
                    now={now}
                    busy={pendingKeys.has(item.key)}
                    onRunAction={runGroupAction}
                  />
                </Suspense>
              )
            }
            const metaParts = [item.containerLabel, hostLabel].filter(Boolean)
            const metaLabel = metaParts.join(' · ')
            return (
              <li
                key={item.key}
                data-testid="archived-workspace"
                className="group/archived-workspace flex h-7 min-w-0 items-center gap-1.5 rounded-md pl-1.5 pr-0.5 transition-colors hover:bg-worktree-sidebar-accent focus-within:bg-worktree-sidebar-accent"
              >
                {item.repo ? (
                  <RepoMark repo={item.repo} size="md" />
                ) : (
                  <Folder className="size-3.5 shrink-0 text-muted-foreground" />
                )}
                <span className="min-w-0 flex-1 truncate text-[13px] leading-4">{item.name}</span>
                {metaLabel ? (
                  <span className="min-w-0 max-w-[40%] shrink truncate text-[10px] leading-none text-muted-foreground">
                    {metaLabel}
                  </span>
                ) : null}
                {/* Revealed on row hover; focus-within keeps it visible for keyboard users. */}
                <span className="flex shrink-0 can-hover:opacity-0 can-hover:group-hover/archived-workspace:opacity-100 focus-within:opacity-100">
                  <Button
                    type="button"
                    variant="ghost"
                    size="xs"
                    disabled={pendingKeys.has(item.key)}
                    aria-label={
                      hostLabel
                        ? t(
                            'sidebar.archivedWorkspaces.restoreOnHostAriaLabel',
                            'Restore {{name}} on {{host}}',
                            { name: item.name, host: hostLabel }
                          )
                        : t('sidebar.archivedWorkspaces.restoreAriaLabel', 'Restore {{name}}', {
                            name: item.name
                          })
                    }
                    onClick={() => void restoreWorkspace(item)}
                    className="shrink-0"
                  >
                    {t('sidebar.archivedWorkspaces.restore', 'Restore')}
                  </Button>
                </span>
              </li>
            )
          })}
        </ul>
      </Collapse>
    </section>
  )
})

export default ArchivedWorkspacesSectionSurface
