import { useAppStore } from '@/store/index'
import { Suspense } from 'react'
import { lazyWithRetry as lazy } from '@/app-shell/startup/lazy-with-retry'
import { useBotGroupForWorkspace } from '../bots/bot-workspace'
import { BotChatsSkeleton } from '../bots/BotChatsSkeleton'
import type { ActiveRightSidebarTab } from '../../../../shared/ui-chrome/ui-chrome-types'
import { physicalWorkspaceOf } from '../../../../shared/workspace/identity/person-workspace-key'

const FileExplorer = lazy(() => import('./file-explorer/panel/FileExplorer'))
const FolderWorkspaceSourceControl = lazy(
  () => import('./folder-workspaces/FolderWorkspaceSourceControlPanel')
)
const SourceControl = lazy(() => import('./source-control/panel/SourceControl'))
const ChecksPanel = lazy(() => import('./checks-panel/ChecksPanel'))
const PortsPanel = lazy(() => import('./ports/PortsPanel'))
const AiVaultSidebarPanel = lazy(() => import('./ai-vault/panel/AiVaultSidebarPanel'))
const FolderWorkspaceWorktreesPanel = lazy(
  () => import('./folder-workspaces/FolderWorkspaceWorktreesPanel')
)
const FolderWorkspacePrChecksPanel = lazy(
  () => import('./hosted-review/folder-checks/FolderWorkspacePrChecksPanel')
)
const BotGroupCodePanel = lazy(() =>
  import('../bots/code/BotGroupCodePanel').then((module) => ({ default: module.BotGroupCodePanel }))
)
const BotGroupCodeStatus = lazy(() =>
  import('../bots/code/BotGroupCodePanel').then((module) => ({
    default: module.BotGroupCodeStatus
  }))
)
const BotActivityPanel = lazy(() => import('../bots/BotActivityPanel'))
const BotConnectorsPanel = lazy(() => import('../bots/BotConnectorsPanel'))
const BotChatsPanel = lazy(() => import('../bots/BotChatsPanel'))
const BotPeoplePanel = lazy(() => import('../bots/people/BotPeoplePanel'))

type RightSidebarPanelContentProps = {
  effectiveTab: ActiveRightSidebarTab
  rightSidebarOpen: boolean
  focusVaultSearch: boolean
  onVaultSearchFocusHandled: () => void
}

export function RightSidebarPanelContent({
  effectiveTab,
  rightSidebarOpen,
  focusVaultSearch,
  onVaultSearchFocusHandled
}: RightSidebarPanelContentProps): React.JSX.Element {
  const isFolderWorkspace = useAppStore((state) =>
    state.activeWorkspaceKey
      ? physicalWorkspaceOf(state.activeWorkspaceKey).startsWith('folder:')
      : false
  )
  const groupPage = useBotGroupForWorkspace(useAppStore((state) => state.activeWorkspaceKey))
  const groupCodeTab =
    groupPage && (effectiveTab === 'explorer' || effectiveTab === 'source-control')
      ? effectiveTab
      : null
  return (
    <div
      className="flex min-h-0 flex-1 flex-col overflow-hidden"
      // Bot panel rows open their hover cards outside this rect's left edge, covering nothing in it.
      data-right-sidebar-panel=""
    >
      {groupPage && rightSidebarOpen ? (
        <Suspense fallback={null}>
          <BotGroupCodeStatus group={groupPage} />
        </Suspense>
      ) : null}
      <Suspense fallback={effectiveTab === 'bot-chats' ? <BotChatsSkeleton toolbar /> : null}>
        {groupPage && groupCodeTab && rightSidebarOpen ? (
          <BotGroupCodePanel key={groupPage.id} group={groupPage} tab={groupCodeTab} />
        ) : null}
        {!groupCodeTab && effectiveTab === 'explorer' && <FileExplorer />}
        {!groupCodeTab &&
          effectiveTab === 'source-control' &&
          (isFolderWorkspace ? (
            rightSidebarOpen && <FolderWorkspaceSourceControl />
          ) : (
            <SourceControl />
          ))}
        {effectiveTab === 'checks' && <ChecksPanel />}
        {/* SSH forwarding needs raw ports.detect data absent from the workspace-scoped status popover. */}
        {effectiveTab === 'ports' && (
          <PortsPanel isVisible={rightSidebarOpen && effectiveTab === 'ports'} />
        )}
        {effectiveTab === 'vault' && (
          <AiVaultSidebarPanel
            focusSearch={focusVaultSearch}
            onFocusSearchHandled={onVaultSearchFocusHandled}
          />
        )}
        {effectiveTab === 'workspaces' && <FolderWorkspaceWorktreesPanel />}
        {effectiveTab === 'pr-checks' && (
          <FolderWorkspacePrChecksPanel
            isVisible={rightSidebarOpen && effectiveTab === 'pr-checks'}
          />
        )}
        {effectiveTab === 'bot-activity' && <BotActivityPanel />}
        {effectiveTab === 'bot-connectors' && <BotConnectorsPanel />}
        {effectiveTab === 'bot-chats' && <BotChatsPanel />}
        {effectiveTab === 'bot-people' && <BotPeoplePanel />}
        {/* Plugin panels render in RetainedPluginPanels, which can keep one alive while hidden. */}
      </Suspense>
    </div>
  )
}
