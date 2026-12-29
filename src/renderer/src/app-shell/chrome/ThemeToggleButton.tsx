import { Moon, Sun } from 'lucide-react'
import { AiViewingIndicator } from '@/components/ai-access/AiViewingIndicator'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { applyDocumentTheme } from '../appearance/document-theme'
import { resolvePaintedTheme } from '../appearance/terminal-app-theme'
import { useAppStore } from '../../store/index'

/** The title bar's right end, wherever the layout puts it: who is looking, then the theme switch. */
export function ThemeToggleButton(): React.JSX.Element {
  return (
    <>
      <AiViewingIndicator />
      <ThemeSwitch />
    </>
  )
}

/** Quick-toggle button switching between Obsidian (dark) and Porcelain (light) themes. */
function ThemeSwitch(): React.JSX.Element {
  const settings = useAppStore((s) => s.settings)
  const updateSettings = useAppStore((s) => s.updateSettings)
  const isDarkTheme =
    settings?.theme === 'dark' ||
    (settings?.theme !== 'light' &&
      typeof document !== 'undefined' &&
      document.documentElement.classList.contains('dark'))
  const nextTheme: 'dark' | 'light' = isDarkTheme ? 'light' : 'dark'
  const themeLabel = isDarkTheme ? '瓷白浅色' : '曜石深色'

  const handleToggleTheme = (): void => {
    if (settings) {
      applyDocumentTheme(resolvePaintedTheme(settings, nextTheme))
    }
    void updateSettings({ theme: nextTheme })
  }

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          className="right-sidebar-header-no-drag mr-1.5 inline-flex h-6 shrink-0 items-center gap-1.5 rounded-md border border-border/70 bg-secondary/70 px-2 text-[11px] font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
          onClick={handleToggleTheme}
          aria-label={isDarkTheme ? '切换至晨雾瓷白主题' : '切换至深空曜石主题'}
        >
          {isDarkTheme ? <Sun className="size-3.5" /> : <Moon className="size-3.5" />}
          {/* The notice beside it needs the room: together they would push onto the window buttons. */}
          <span className="hidden md:inline [[data-ai-viewing]+button>&]:hidden">{themeLabel}</span>
        </button>
      </TooltipTrigger>
      <TooltipContent side="bottom" sideOffset={6}>
        {isDarkTheme ? '切换至晨雾瓷白主题' : '切换至深空曜石主题'}
      </TooltipContent>
    </Tooltip>
  )
}
