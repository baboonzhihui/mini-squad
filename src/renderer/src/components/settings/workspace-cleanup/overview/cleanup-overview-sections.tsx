import type React from 'react'
import { useMemo } from 'react'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '@/components/ui/button'
import { LoadingSpinner } from '@/components/ui/LoadingSpinner'
import { useNow } from '@/lib/window-activity/use-now'
import { useAppStore } from '@/store'
import { selectWorktreesByRepo } from '@/store/workspaces/catalog/workspace-record-fields'
import type { BotGroup } from '../../../../../../shared/bots/bot-group'
import type { BotGroupCleanupPolicy } from '../../../../../../shared/bots/bot-group-cleanup-policy'
import type { RuntimeClientTarget } from '../../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { matchesSettingsSearch, type SettingsSearchEntry } from '../../search/settings-search'
import { SettingsGroup, SettingsGroupScrollRows } from '../../section-layout/SettingsGroup'
import { getWorkspaceCleanupSettingsSearchParts } from '../workspace-cleanup-settings-search'
import {
  ArchivedGroupRow,
  InProgressGroupRow,
  NeedsYouGroupRow,
  type GroupRowProps
} from './cleanup-group-rows'
import { isLeftCopy, sortGroupsForCleanup } from './cleanup-group-sections'
import { ArchivedWorkspaceRow, useArchivedWorkspaces } from './cleanup-archived-workspaces'
import { projectBranchRows, projectCopyRows, projectWorktreeRows } from './cleanup-project-rows'
import { MergedBranchesButton } from './cleanup-merged-branches'
import { useCleanupOverview } from './use-cleanup-overview'
import { usePendingWork } from './use-pending-work'

function Section({
  entry,
  query,
  rows,
  action
}: {
  entry: SettingsSearchEntry
  query: string
  rows: React.ReactNode[]
  action?: React.ReactNode
}): React.JSX.Element | null {
  if (rows.length === 0 || !matchesSettingsSearch(query, [entry])) {
    return null
  }
  return (
    <div data-settings-search-title={entry.title}>
      <SettingsGroup title={entry.title} description={entry.description} action={action} wrapAction>
        <SettingsGroupScrollRows rowCount={rows.length} label={entry.title}>
          {rows}
        </SettingsGroupScrollRows>
      </SettingsGroup>
    </div>
  )
}

/** What waits for the owner, what is in progress, what is archived, and what other tools and old
 *  branches left behind. A section with nothing in it isn't shown. */
export function CleanupOverviewSections({
  owner,
  policy,
  query
}: {
  owner: RuntimeClientTarget
  policy: BotGroupCleanupPolicy | null
  query: string
}): React.JSX.Element {
  const t = useTranslate()
  const search = getWorkspaceCleanupSettingsSearchParts()
  const now = useNow(60_000)
  const pending = usePendingWork()
  const overview = useCleanupOverview(owner)
  const { hostId, groups, codeByGroup, projects, refreshProject } = overview
  const worktreesByRepo = useAppStore(selectWorktreesByRepo)
  const archivedWorkspaces = useArchivedWorkspaces(hostId)
  const sections = useMemo(
    () => sortGroupsForCleanup(groups, codeByGroup, policy, now),
    [groups, codeByGroup, policy, now]
  )
  const groupRows = (
    list: readonly BotGroup[],
    Row: (props: GroupRowProps) => React.JSX.Element
  ): React.ReactNode[] =>
    list.map((group) => (
      <Row
        key={group.id}
        group={group}
        cleanup={codeByGroup.get(group.id)}
        policy={policy}
        now={now}
        pending={pending}
        onChanged={overview.refreshGroups}
      />
    ))
  const onProject = { owner, hostId, pending, refreshProject }

  return (
    <>
      <Section
        entry={search.needsYou}
        query={query}
        rows={[
          ...groupRows(sections.needsYou, NeedsYouGroupRow),
          ...projects.flatMap((entry) =>
            projectCopyRows(entry, onProject, (copy) => isLeftCopy(copy, now))
          )
        ]}
      />
      <Section
        entry={search.inProgress}
        query={query}
        rows={groupRows(sections.inProgress, InProgressGroupRow)}
      />
      <Section
        entry={search.archived}
        query={query}
        rows={[
          ...groupRows(sections.archived, ArchivedGroupRow),
          ...archivedWorkspaces.map((item) => (
            <ArchivedWorkspaceRow key={item.key} item={item} pending={pending} />
          ))
        ]}
      />
      <Section
        entry={search.otherTools}
        query={query}
        rows={projects.flatMap((entry) => projectWorktreeRows(entry, onProject, worktreesByRepo))}
      />
      <Section
        entry={search.looseBranches}
        query={query}
        rows={projects.flatMap((entry) => projectBranchRows(entry, onProject))}
        action={<MergedBranchesButton projects={projects} {...onProject} />}
      />
      {overview.reading ? (
        <p className="flex items-center gap-2 px-1 text-xs text-muted-foreground" role="status">
          <LoadingSpinner className="size-3.5" />
          {t('cleanupPage.reading', 'Reading groups, worktrees and branches…')}
        </p>
      ) : null}
      {overview.unread.length > 0 ? (
        <p className="px-1 text-xs text-muted-foreground">
          {t('cleanupPage.projectsUnread', 'Couldn’t read: {{projects}}', {
            projects: overview.unread.map((repo) => repo.displayName).join(', ')
          })}{' '}
          <Button
            type="button"
            variant="link-quiet"
            size="inline"
            className="text-xs"
            onClick={() => overview.unread.forEach(({ id }) => void refreshProject(id))}
          >
            {t('components.settings.workspaceCleanup.retry', 'Try again')}
          </Button>
        </p>
      ) : null}
    </>
  )
}
