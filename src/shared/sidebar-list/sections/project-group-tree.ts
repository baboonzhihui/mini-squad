// The desktop sidebar and the paired phone both list through this walk.
import type { ProjectGroup } from '../../project/groups/project-group-types'
import type { ProjectSectionEntry, ProjectSectionRepo } from './project-section-grouping'
import type { Repo } from '../../repository/repo-types'
import type { ProjectOrderBy } from '../../ui-chrome/ui-chrome-types'
import {
  getDistinctProjectGroups,
  getEffectiveProjectGroupManualRank
} from '../../project/groups/project-groups'
import {
  compareRecentRank,
  createRecentRankLookup,
  withRepoSectionDisplayLabels,
  type ActivityItem
} from './project-section-order'
import { compareRootProjectEntries } from './root-project-order'
import { compareCodePoints, compareSidebarText } from '../sorting/text-order'

type GroupedProjectEntry = ProjectSectionEntry<
  ActivityItem,
  ProjectSectionRepo & Partial<Pick<Repo, 'projectGroupId' | 'projectGroupOrder'>>
>

export type ProjectGroupTreeVisitor<V extends GroupedProjectEntry> = {
  /** Lists a group header; returns whether its contents follow (false when collapsed). */
  group: (group: ProjectGroup, depth: number, count: number) => boolean
  projects: (entries: [string, V][], depth: number) => void
}

export function walkProjectGroupTree<V extends GroupedProjectEntry>(
  args: {
    entries: readonly [string, V][]
    projectGroups: readonly ProjectGroup[]
    /** Folder workspaces per group; they count toward its header. */
    folderCountByGroupId: ReadonlyMap<string, number>
    hideEmptyGroups?: boolean
    projectOrderBy: ProjectOrderBy
    repoOrder: ReadonlyMap<string, number> | undefined
  },
  visit: ProjectGroupTreeVisitor<V>
): void {
  const { entries, projectGroups, folderCountByGroupId, projectOrderBy, repoOrder } = args

  const sortProjects = (list: [string, V][]): [string, V][] => {
    if (projectOrderBy === 'recent') {
      if (list.length < 2) {
        return [...list]
      }
      const getRecentRank = createRecentRankLookup<[string, V]>()
      return [...list].sort((left, right) =>
        compareRecentRank(getRecentRank(left), getRecentRank(right))
      )
    }
    // Use projectGroupOrder with repoOrder fallback so drag midpoint ranks match rendered order.
    return [...list].sort((left, right) => {
      const leftRank = getEffectiveProjectGroupManualRank(left[1].repo, repoOrder)
      const rightRank = getEffectiveProjectGroupManualRank(right[1].repo, repoOrder)
      return leftRank - rightRank
    })
  }

  // A legacy folder may own workspaces directly. Keep its stable identity as a folder project.
  const folderProjects = getDistinctProjectGroups(projectGroups)
    .filter((group) => (folderCountByGroupId.get(group.id) ?? 0) > 0)
    .sort(
      (left, right) =>
        left.tabOrder - right.tabOrder ||
        compareSidebarText(left.name, right.name) ||
        compareCodePoints(left.id, right.id)
    )
  const rootEntries: ({ projectGroup: ProjectGroup } | { repoEntry: [string, V] })[] = [
    ...folderProjects.map((projectGroup) => ({ projectGroup })),
    ...withRepoSectionDisplayLabels(sortProjects([...entries])).map((repoEntry) => ({ repoEntry }))
  ]
  if (projectOrderBy === 'manual') {
    rootEntries.sort((left, right) => {
      const leftEntry =
        'projectGroup' in left
          ? { kind: 'group' as const, group: left.projectGroup }
          : left.repoEntry[1].repo
            ? { kind: 'repo' as const, repo: left.repoEntry[1].repo }
            : null
      const rightEntry =
        'projectGroup' in right
          ? { kind: 'group' as const, group: right.projectGroup }
          : right.repoEntry[1].repo
            ? { kind: 'repo' as const, repo: right.repoEntry[1].repo }
            : null
      return leftEntry && rightEntry
        ? compareRootProjectEntries(leftEntry, rightEntry, repoOrder)
        : 0
    })
  }
  for (const entry of rootEntries) {
    if ('projectGroup' in entry) {
      visit.group(entry.projectGroup, 0, folderCountByGroupId.get(entry.projectGroup.id) ?? 0)
    } else {
      visit.projects([entry.repoEntry], 0)
    }
  }
}
