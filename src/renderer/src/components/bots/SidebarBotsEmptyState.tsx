import type { JSX } from 'react'
import { Plus, Users } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { ContextMenu, ContextMenuTrigger } from '@/components/ui/context-menu'
import { HideSidebarMenu } from '@/components/sidebar/chrome/sidebar-nav-controls'
import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import { useAppStore } from '@/store'

/**
 * Empty state for the Squad sidebar section: opens the Squad Manager to batch-create a team,
 * or lets users create a single bot directly or hide the section via context menu.
 */
export function SidebarBotsEmptyState({ onNewBot }: { onNewBot: () => void }): JSX.Element {
  const updateSettings = useAppStore((s) => s.updateSettings)
  const openSquadManagerPage = useAppStore((s) => s.openSquadManagerPage)
  const canSkip = !isWebClientLocation()
  const skipBots = (): void => {
    void updateSettings({ botsEnabled: false })
  }

  const card = (
    <div className="mx-2 rounded-xl border border-border/70 bg-card p-3 shadow-xs">
      <div className="flex items-start gap-2.5">
        <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-primary/15 text-primary">
          <Users className="size-3.5" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-xs font-semibold text-foreground">组建特战小队</div>
          <p className="mt-0.5 text-2xs leading-relaxed text-muted-foreground">
            由管理员按角色模板批量建队拉群
          </p>
        </div>
      </div>
      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
        <Button type="button" size="xs" onClick={openSquadManagerPage}>
          管理员 · 一键建队
        </Button>
        <Button type="button" size="xs" variant="ghost-muted" onClick={onNewBot}>
          <Plus />
          新建 Bot
        </Button>
      </div>
    </div>
  )
  if (!canSkip) {
    return card
  }
  return (
    <ContextMenu>
      <ContextMenuTrigger asChild>{card}</ContextMenuTrigger>
      <HideSidebarMenu onHide={skipBots} />
    </ContextMenu>
  )
}
