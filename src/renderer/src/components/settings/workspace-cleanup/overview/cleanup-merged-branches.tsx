import { useTranslate } from '@/i18n/use-translate'
import { Button } from '@/components/ui/button'
import type { OnProject } from './cleanup-project-rows'
import type { CleanupProjectOnHost } from './use-cleanup-overview'
import { useLeftoverRemoval } from './use-leftover-removal'

/** One button for each project that has branches with nothing left to lose. */
export function MergedBranchesButton({
  projects,
  ...on
}: OnProject & { projects: readonly CleanupProjectOnHost[] }): React.JSX.Element {
  return (
    <div className="flex flex-wrap justify-end gap-1">
      {projects.map((entry) => (
        <ProjectButton key={entry.repo.id} entry={entry} named={projects.length > 1} {...on} />
      ))}
    </div>
  )
}

function ProjectButton({
  entry: { repo, project },
  named,
  owner,
  pending,
  refreshProject
}: OnProject & { entry: CleanupProjectOnHost; named: boolean }): React.JSX.Element | null {
  const t = useTranslate()
  const removal = useLeftoverRemoval(owner, project)
  const merged = project.branches.filter((branch) => !branch.longLived && branch.unmerged === 0)
  // One branch has its own button.
  if (merged.length < 2) {
    return null
  }
  const key = `merged:${repo.id}`
  return (
    <Button
      type="button"
      variant="outline"
      size="xs"
      disabled={pending.isPending(key)}
      onClick={() =>
        pending.run(key, async () => {
          await removal.removeMergedBranches(merged)
          await refreshProject(repo.id)
        })
      }
    >
      {named
        ? t('cleanupPage.deleteMergedOf', 'Delete {{count}} merged in {{project}}', {
            count: merged.length,
            project: repo.displayName
          })
        : t('cleanupPage.deleteMerged', 'Delete {{count}} merged', { count: merged.length })}
    </Button>
  )
}
