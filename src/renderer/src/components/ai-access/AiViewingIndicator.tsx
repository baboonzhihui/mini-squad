import { useEffect, useState } from 'react'
import { Eye } from 'lucide-react'
import { useTranslate } from '@/i18n/use-translate'

/** Long enough to notice, and to stay steady while an AI looks several times in a row. */
const SHOWN_MS = 8_000

/** In the title bar while an AI is looking at this window. */
export function AiViewingIndicator(): React.JSX.Element | null {
  const t = useTranslate()
  const [shown, setShown] = useState(false)
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const unsubscribe = window.api.app.onAiViewed?.(() => {
      setShown(true)
      clearTimeout(timer)
      timer = setTimeout(() => setShown(false), SHOWN_MS)
    })
    return () => {
      clearTimeout(timer)
      unsubscribe?.()
    }
  }, [])
  return shown ? (
    <span
      role="status"
      className="mr-1.5 inline-flex h-6 shrink-0 items-center gap-1.5 rounded-md border border-border/70 bg-secondary/70 px-2 text-[11px] font-medium text-foreground"
    >
      <Eye className="size-3.5" />
      {t('aiAccess.viewing', 'AI is viewing this window')}
    </span>
  ) : null
}
