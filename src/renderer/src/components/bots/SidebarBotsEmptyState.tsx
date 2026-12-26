import { useState, type JSX } from 'react'
import { Plus, Users } from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { ContextMenu, ContextMenuTrigger } from '@/components/ui/context-menu'
import { HideSidebarMenu } from '@/components/sidebar/chrome/sidebar-nav-controls'
import { isWebClientLocation } from '@/app-shell/platform/web-client-location'
import { useAppStore } from '@/store'
import { addCommonSquadBots } from './squad-manager-contract'
import { squadManagerErrorMessage } from './squad-manager-errors'

/** No bots yet: add the common roles at once, or make one. */
export function SidebarBotsEmptyState({ onNewBot }: { onNewBot: () => void }): JSX.Element {
  const updateSettings = useAppStore((s) => s.updateSettings)
  const [adding, setAdding] = useState(false)
  const canSkip = !isWebClientLocation()
  const skipBots = (): void => {
    void updateSettings({ botsEnabled: false })
  }
  const addCommon = async (): Promise<void> => {
    setAdding(true)
    try {
      await addCommonSquadBots()
    } catch (error) {
      toast.error(squadManagerErrorMessage(error))
    }
    setAdding(false)
  }

  const card = (
    <div className="mx-2 rounded-xl border border-border/70 bg-card p-3 shadow-xs">
      <div className="flex items-start gap-2.5">
        <span className="flex size-7 shrink-0 items-center justify-center rounded-lg bg-primary/15 text-primary">
          <Users className="size-3.5" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-xs font-semibold text-foreground">还没有 Bot</div>
          <p className="mt-0.5 text-2xs leading-relaxed text-muted-foreground">
            先添加常用的产品、前端、后端、测试等 Bot，或自己新建一个
          </p>
        </div>
      </div>
      <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
        {/* They are made on this computer, which a browser window is not. */}
        {canSkip ? (
          <Button type="button" size="xs" disabled={adding} onClick={() => void addCommon()}>
            {adding ? '正在添加…' : '添加常用 Bot'}
          </Button>
        ) : null}
        <Button type="button" size="xs" variant="ghost-muted" disabled={adding} onClick={onNewBot}>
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
