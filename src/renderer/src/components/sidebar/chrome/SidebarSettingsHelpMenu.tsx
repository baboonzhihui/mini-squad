import React from 'react'
import { CircleHelp, Settings } from 'lucide-react'
import { useAppStore } from '@/store/index'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useShortcutKeyDetails } from '@/lib/keyboard/useShortcutLabel'
import { ShortcutKeyCombo } from '@/components/ui/ShortcutKeyCombo'
import { useTranslate } from '@/i18n/use-translate'
import type { SetupMilestones } from './help-menu-controller'
import { HelpMenu } from './HelpMenu'

export function SettingsTooltipLabel(): React.JSX.Element {
  const t = useTranslate()
  const settingsShortcut = useShortcutKeyDetails('app.settings')
  return (
    <>
      {t('auto.components.sidebar.SidebarSettingsHelpMenu.a428c25998', 'Settings')}
      {settingsShortcut.keys.length > 0 ? (
        <ShortcutKeyCombo
          keys={settingsShortcut.keys}
          doubleTap={settingsShortcut.doubleTap}
          className="gap-0.5"
          keyCapClassName="min-w-0 border-background/20 bg-background/10 px-1 py-0 text-[10px] text-background shadow-none"
          separatorClassName="text-[10px] text-background/70"
        />
      ) : null}
    </>
  )
}

export function useSetupMilestones(): SetupMilestones | null {
  return null
}

export function TitlebarSettingsButton(): React.JSX.Element {
  const t = useTranslate()
  const openSettingsPage = useAppStore((s) => s.openSettingsPage)
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          className="titlebar-icon-button"
          type="button"
          aria-label={t('auto.components.sidebar.SidebarSettingsHelpMenu.a428c25998', 'Settings')}
          onClick={openSettingsPage}
        >
          <Settings size={16} />
        </button>
      </TooltipTrigger>
      <TooltipContent side="bottom" sideOffset={6}>
        <span className="flex items-center gap-1.5">
          <SettingsTooltipLabel />
        </span>
      </TooltipContent>
    </Tooltip>
  )
}

export function SidebarHelpMenu(): React.JSX.Element {
  const t = useTranslate()
  const milestones = useSetupMilestones()
  return (
    <HelpMenu
      side="top"
      align="start"
      milestones={milestones}
      trigger={
        <Button
          variant="ghost"
          size="icon-xs"
          type="button"
          aria-label={t('auto.components.sidebar.SidebarSettingsHelpMenu.2991a0106c', 'Help')}
          className="text-muted-foreground"
        >
          <CircleHelp className="size-3.5" />
        </Button>
      }
    />
  )
}
