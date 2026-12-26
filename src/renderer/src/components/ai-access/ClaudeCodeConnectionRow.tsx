import { useEffect, useState } from 'react'
import { CheckCircle2 } from 'lucide-react'
import { toast } from 'sonner'
import type { ClaudeCodeConnection } from '../../../../shared/ai-access/claude-code-connection'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '../ui/button'

/** Adds Squad to this computer's Claude Code in one click, and says whether it is there. */
export function ClaudeCodeConnectionRow(): React.JSX.Element {
  const t = useTranslate()
  const [state, setState] = useState<ClaudeCodeConnection | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    let live = true
    const read = (): void => {
      void window.api.cli
        .getClaudeCodeConnection()
        .then((next) => live && setState(next))
        .catch(() => undefined)
    }
    read()
    // It may have been changed from a terminal meanwhile.
    window.addEventListener('focus', read)
    return () => {
      live = false
      window.removeEventListener('focus', read)
    }
  }, [])
  const change = async (connect: boolean): Promise<void> => {
    setBusy(true)
    try {
      setState(await window.api.cli.setClaudeCodeConnection(connect))
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error))
    }
    setBusy(false)
  }
  const description: Record<ClaudeCodeConnection, string> = {
    connected: t(
      'aiAccess.claudeCode.connected',
      'Connected. Claude Code sessions you start from now on can use Squad.'
    ),
    other: t(
      'aiAccess.claudeCode.other',
      'It starts another copy of Squad. Update it to use this one.'
    ),
    disconnected: t(
      'aiAccess.claudeCode.disconnected',
      'Not connected. Connecting adds Squad to the MCP servers of Claude Code on this computer.'
    ),
    'not-installed': t(
      'aiAccess.claudeCode.notInstalled',
      'Claude Code was not found on this computer.'
    )
  }
  return (
    <div data-settings-row="" className="flex items-center justify-between gap-4 py-2">
      <div className="min-w-0 space-y-0.5">
        <p className="flex items-center gap-1.5 text-sm font-medium">
          Claude Code
          {state === 'connected' ? <CheckCircle2 className="size-3.5 text-status-success" /> : null}
        </p>
        <p className="text-settings-detail text-muted-foreground">
          {state
            ? description[state]
            : t('aiAccess.claudeCode.checking', 'Checking whether it is connected…')}
        </p>
      </div>
      {state && state !== 'not-installed' ? (
        <Button
          variant="outline"
          size="sm"
          disabled={busy}
          onClick={() => void change(state !== 'connected')}
        >
          {state === 'connected'
            ? t('aiAccess.claudeCode.disconnect', 'Disconnect')
            : state === 'other'
              ? t('aiAccess.claudeCode.update', 'Update')
              : t('aiAccess.claudeCode.connect', 'Connect')}
        </Button>
      ) : null}
    </div>
  )
}
