import { cn } from '@/lib/class-names'
import { useTranslate } from '@/i18n/use-translate'
import type { SettingsSetupGuideProgress } from '../setup-guide/settings-setup-guide-progress'

export function SettingsSetupGuideNavRow({
  progress,
  setupActive,
  onSelect
}: {
  progress: SettingsSetupGuideProgress
  setupActive: boolean
  onSelect: () => void
}): React.JSX.Element {
  const t = useTranslate()
  return (
    <button
      type="button"
      aria-current={setupActive ? 'page' : undefined}
      aria-label={t(
        'auto.components.settings.SettingsSidebar.82db1b7de4',
        'Onboarding checklist, {{value0}} of {{value1}} done. Show setup guide.',
        { value0: progress.doneCount, value1: progress.total }
      )}
      onClick={onSelect}
      className={cn(
        'flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left outline-none transition-colors focus-visible:ring-[3px] focus-visible:ring-worktree-sidebar-ring/50',
        setupActive
          ? 'bg-worktree-sidebar-accent font-medium text-worktree-sidebar-accent-foreground'
          : 'text-worktree-sidebar-foreground/60 hover:bg-worktree-sidebar-foreground/8 hover:text-worktree-sidebar-foreground'
      )}
    >
      <span className="shrink-0 rounded-full bg-muted px-1.5 text-[10px] leading-4 text-muted-foreground tabular-nums">
        {progress.doneCount}/{progress.total}
      </span>
      <span className="min-w-0 flex-1 truncate text-[13px] font-medium leading-4">
        {t('auto.components.settings.SettingsSidebar.6503182299', 'Onboarding checklist')}
      </span>
    </button>
  )
}
