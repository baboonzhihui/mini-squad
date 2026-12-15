import React, { lazy, Suspense, useCallback, useRef } from 'react'
import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host/execution-host'
import { useBotHostProjects, useBotHostedAddProject } from './BotProjectPicker'

const HostedAddRepoDialog = lazy(
  () => import('@/components/sidebar/project-admission/dialog/AddRepoDialog')
)

/** The squad manager's project picker: choose an existing local project or add a folder in place. */
export function SquadManagerProjectSelect({
  value,
  onChange,
  disabled
}: {
  value: string
  onChange: (projectId: string) => void
  disabled: boolean
}): React.JSX.Element {
  const t = useTranslate()
  const projects = useBotHostProjects(LOCAL_EXECUTION_HOST_ID)
  const nameInputRef = useRef<HTMLInputElement | null>(null)
  const selectAddedProjectRepo = useCallback(
    (repoId: string) => {
      const state = useAppStore.getState()
      const projectId =
        state.projectHostSetups.find((setup) => setup.repoId === repoId)?.projectId ??
        state.projects.find((project) => project.sourceRepoIds.includes(repoId))?.id
      if (projectId) {
        onChange(projectId)
      }
    },
    [onChange]
  )
  const addProject = useBotHostedAddProject(
    LOCAL_EXECUTION_HOST_ID,
    nameInputRef,
    selectAddedProjectRepo
  )
  return (
    <div className="flex min-w-0 items-center gap-1.5">
      <select
        aria-label={t('bots.groups.projectLabel', 'Project')}
        disabled={disabled}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="h-8 min-w-0 flex-1 rounded-md border border-input bg-background px-2.5 text-xs text-foreground outline-none focus-visible:ring-1 focus-visible:ring-ring"
      >
        <option value="">{t('bots.groups.projectNone', 'No project (standalone folder)')}</option>
        {projects.map((project) => (
          <option key={project.id} value={project.id}>
            {project.displayName}
          </option>
        ))}
      </select>
      <Button
        type="button"
        variant="outline"
        size="xs"
        disabled={disabled}
        onClick={addProject.handleOpenAddProject}
      >
        {t('bots.manager.chooseFolder', 'Choose folder…')}
      </Button>
      {addProject.addProjectMounted ? (
        <Suspense fallback={null}>
          <HostedAddRepoDialog hosted={addProject.addProjectController} />
        </Suspense>
      ) : null}
    </div>
  )
}
