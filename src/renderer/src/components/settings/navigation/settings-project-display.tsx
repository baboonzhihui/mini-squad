import { useMemo } from 'react'
import { Laptop, Server, Terminal } from 'lucide-react'
import { useShallow } from 'zustand/react/shallow'
import type { ProjectHostSetup } from '../../../../../shared/project/project-types'
import type { Repo } from '../../../../../shared/repository/repo-types'
import {
  getRepoExecutionHostId,
  parseExecutionHostId
} from '../../../../../shared/execution-host/execution-host'
import type { RepoIcon } from '../../../../../shared/repository/appearance/repo-icon'
import { useAppStore } from '@/store'
import type { AppState } from '@/store/types'
import { useTranslate, type Translate } from '@/i18n/use-translate'
import { selectExecutionHostDisplayLabel } from '@/runtime/hosts/display/execution-host-display-label'
import { getSettingsCheckoutHostId, getSettingsProjectNameSuffixes } from './settings-checkout-list'
import type { SettingsProject } from './settings-project-list'

export type SettingsProjectNavSection = {
  id: string
  title: string
  project?: SettingsProject
  badgeColor?: string
  repoIcon?: RepoIcon | null
}

export function SettingsCheckoutHostIcon({
  setup
}: {
  setup: ProjectHostSetup
}): React.JSX.Element {
  const kind = parseExecutionHostId(getSettingsCheckoutHostId(setup))?.kind
  const Icon = kind === 'local' ? Laptop : kind === 'ssh' ? Terminal : Server
  return <Icon className="size-4 shrink-0" aria-hidden />
}

export function selectSettingsCheckoutHostLabel(
  state: AppState,
  setup: ProjectHostSetup,
  t: Translate
): string {
  const hostId = getSettingsCheckoutHostId(setup)
  const label = selectExecutionHostDisplayLabel(state, hostId, {
    sshEnvironmentId: setup.runtimeOwnerEnvironmentId,
    t
  })
  return parseExecutionHostId(hostId)?.kind === 'ssh' && hostId !== setup.hostId
    ? t('auto.components.settings.RepositoryPane.nestedHostLabel', '{{value0}} via {{value1}}', {
        value0: label,
        value1: selectExecutionHostDisplayLabel(state, setup.hostId, { t })
      })
    : label
}

/** Which host's copy a project page shows, once the project is on several. */
export function SettingsProjectHostNote({
  setups,
  repo
}: {
  setups: readonly ProjectHostSetup[]
  repo: Repo
}): React.JSX.Element | null {
  const t = useTranslate()
  const shown =
    setups.length > 1
      ? setups.find(
          (setup) => setup.repoId === repo.id && setup.hostId === getRepoExecutionHostId(repo)
        )
      : undefined
  const host = useAppStore((state) =>
    shown ? selectSettingsCheckoutHostLabel(state, shown, t) : null
  )
  return shown ? <>{` · ${host} · ${shown.path}`}</> : null
}

export function useSettingsProjectSuffixes(
  repoSections: readonly SettingsProjectNavSection[]
): ReadonlyMap<string, string> {
  const t = useTranslate()
  const sameNameProjects = useMemo(() => {
    const titleCounts = new Map<string, number>()
    for (const { title } of repoSections) {
      titleCounts.set(title, (titleCounts.get(title) ?? 0) + 1)
    }
    return repoSections.flatMap(({ id, title, project }) => {
      if ((titleCounts.get(title) ?? 0) < 2 || !project) {
        return []
      }
      const setup = project.setups.find((entry) => entry.repoId === project.representativeRepoId)
      return setup ? [{ id, title, setup }] : []
    })
  }, [repoSections])
  const sameNameHosts = useAppStore(
    useShallow((state) =>
      sameNameProjects.map(({ setup }) => selectSettingsCheckoutHostLabel(state, setup, t))
    )
  )
  return useMemo(
    () =>
      getSettingsProjectNameSuffixes(
        sameNameProjects.map((entry, index) => ({ ...entry, host: sameNameHosts[index] }))
      ),
    [sameNameHosts, sameNameProjects]
  )
}
