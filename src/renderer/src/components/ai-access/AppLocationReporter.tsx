import { useEffect } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { selectFrontTab } from '@/store/slices/tabs/active-tab-selection'
import { useAppStore } from '@/store'

/** Tells main what the window shows, so AI access can say where a click went. */
export function AppLocationReporter(): null {
  const [view, workspaceId, tabId, kind, title, entityId] = useAppStore(
    useShallow((state) => {
      const tab = selectFrontTab(state)
      return [
        state.activeView,
        state.activeWorkspaceKey ?? state.activeWorktreeId,
        tab?.id,
        tab?.contentType,
        tab?.customLabel ?? tab?.label,
        tab?.entityId
      ] as const
    })
  )
  useEffect(() => {
    window.api.app.reportLocation?.({
      view,
      ...(workspaceId ? { workspaceId } : {}),
      ...(tabId && kind && entityId
        ? { tab: { id: tabId, kind, title: title ?? '', entityId } }
        : {})
    })
  }, [view, workspaceId, tabId, kind, title, entityId])
  return null
}
