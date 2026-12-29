import { useEffect, useState } from 'react'
import { Eye, MousePointerClick } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store'
import type { AiAccessUse } from '../../../../shared/ai-access/ai-access-contract'
import { Button } from '../ui/button'

/** Long enough to notice, and to stay steady while an AI looks several times in a row. */
const SHOWN_MS = 8_000

/** In the title bar while an AI is looking at this window or operating it. */
export function AiViewingIndicator(): React.JSX.Element | null {
  const t = useTranslate()
  const [use, setUse] = useState<AiAccessUse | null>(null)
  const updateSettings = useAppStore((s) => s.updateSettings)
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const unsubscribe = window.api?.app?.onAiViewed?.((next) => {
      // An AI looks after each input, which must not hide that it is operating.
      setUse((current) => (current === 'acted' ? current : next))
      clearTimeout(timer)
      timer = setTimeout(() => setUse(null), SHOWN_MS)
    })
    return () => {
      clearTimeout(timer)
      unsubscribe?.()
    }
  }, [])
  return use ? (
    <span
      role="status"
      data-ai-viewing=""
      className="mr-1.5 inline-flex h-6 min-w-0 items-center gap-1.5 rounded-md border border-border/70 bg-secondary/70 px-2 text-[11px] font-medium text-foreground"
    >
      {use === 'acted' ? (
        <>
          <MousePointerClick className="size-3.5 shrink-0" />
          <span className="truncate" title={t('aiAccess.operating', 'AI is operating Squad')}>
            {t('aiAccess.operating', 'AI is operating Squad')}
          </span>
          <Button
            variant="ghost"
            size="xs"
            className="shrink-0"
            onClick={() => {
              void updateSettings({ aiAccessControl: false })
              setUse(null)
            }}
          >
            {t('aiAccess.stopOperating', 'Turn off')}
          </Button>
        </>
      ) : (
        <>
          <Eye className="size-3.5 shrink-0" />
          <span className="truncate">{t('aiAccess.viewing', 'AI is viewing this window')}</span>
        </>
      )}
    </span>
  ) : null
}
