import { useSyncExternalStore } from 'react'

type NewProjectGroupDialogState = { open: boolean; projectId: string }

let current: NewProjectGroupDialogState = { open: false, projectId: '' }
const listeners = new Set<() => void>()

function publish(next: NewProjectGroupDialogState): void {
  current = next
  for (const listener of listeners) {
    listener()
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

/** Opens the new-group dialog, optionally prefilled with the project it was started from. */
export function openNewProjectGroupDialog(projectId = ''): void {
  publish({ open: true, projectId })
}

export function closeNewProjectGroupDialog(): void {
  publish({ open: false, projectId: '' })
}

export function useNewProjectGroupDialog(): NewProjectGroupDialogState {
  return useSyncExternalStore(
    subscribe,
    () => current,
    () => current
  )
}
