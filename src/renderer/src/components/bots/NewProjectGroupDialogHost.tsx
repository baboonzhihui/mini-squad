import React from 'react'
import { LazyBotGroupMembersDialog } from './lazy-bot-dialogs'
import { closeNewProjectGroupDialog, useNewProjectGroupDialog } from './new-project-group-dialog'

/** Mounts the single new-group dialog opened from a project's header menu. */
export function NewProjectGroupDialogHost(): React.JSX.Element | null {
  const state = useNewProjectGroupDialog()
  return state.open ? (
    <LazyBotGroupMembersDialog
      initialProjectId={state.projectId}
      onClose={closeNewProjectGroupDialog}
    />
  ) : null
}
