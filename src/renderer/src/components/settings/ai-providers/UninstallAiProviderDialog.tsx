import { useId, useState } from 'react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { useTranslate } from '@/i18n/use-translate'
import { uninstallAiProvider } from '@/runtime/ai-providers/ai-providers-client'
import type { AiProvider } from '../../../../../shared/ai-providers/ai-provider-catalog'
import type {
  AiProviderBotUse,
  AiProviderState
} from '../../../../../shared/ai-providers/ai-provider-installation'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'

/** Confirms an uninstall; while bots run on the provider it names them instead, and offers no way on. */
export function UninstallAiProviderDialog({
  target,
  provider,
  state,
  onOpenBot,
  onClose,
  onUninstalled
}: {
  target: RuntimeClientTarget
  provider: AiProvider
  state: AiProviderState
  /** Absent where a bot's settings can't open, such as another host's. */
  onOpenBot?: (botId: string) => void
  onClose: () => void
  onUninstalled: () => void
}): React.JSX.Element {
  const t = useTranslate()
  const clearId = useId()
  const [clearSignIn, setClearSignIn] = useState(false)
  const [pending, setPending] = useState(false)
  // A bot moved to the provider after the list was read still stops it.
  const [foundBots, setFoundBots] = useState<readonly AiProviderBotUse[] | null>(null)
  const bots = foundBots ?? state.bots
  const { name } = provider

  const attempt = async (): Promise<void> => {
    try {
      const reply = await uninstallAiProvider(target, provider.id, clearSignIn)
      if (reply.status === 'in-use') {
        setFoundBots(reply.bots)
        return
      }
      if (reply.clearFailed !== undefined) {
        toast.error(
          t(
            'settings.aiProviders.clearFailed',
            '{{name}} is uninstalled, but its saved sign-in couldn’t all be cleared: {{reason}}',
            { name, reason: reply.clearFailed }
          )
        )
      }
      onUninstalled()
    } catch (error) {
      console.warn('[ai-providers] could not uninstall', error)
      toast.error(
        t('settings.aiProviders.uninstallFailed', 'Couldn’t uninstall {{name}}. Try again.', {
          name
        })
      )
    }
  }

  const uninstall = async (): Promise<void> => {
    setPending(true)
    await attempt().finally(() => setPending(false))
  }

  return (
    <Dialog open onOpenChange={(open) => !open && !pending && onClose()}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>
            {bots.length > 0
              ? t('settings.aiProviders.inUseTitle', '{{name}} is in use', { name })
              : t('settings.aiProviders.uninstallTitle', 'Uninstall {{name}}?', { name })}
          </DialogTitle>
          <DialogDescription>
            {bots.length > 0
              ? t(
                  'settings.aiProviders.inUseDescription',
                  'Switch these bots to another engine first, then uninstall it.'
                )
              : t(
                  'settings.aiProviders.uninstallDescription',
                  'It no longer shows in groups, bots, workspaces or the status bar. Its settings are kept for when you install it again.'
                )}
          </DialogDescription>
        </DialogHeader>
        {bots.length > 0 ? (
          <ul className="scrollbar-sleek max-h-60 divide-y divide-border overflow-y-auto rounded-md border border-border">
            {bots.map((bot) => (
              <li key={bot.id} className="flex min-h-10 items-center gap-3 px-3 py-1.5 text-sm">
                <span className="min-w-0 flex-1 truncate">{bot.name}</span>
                {onOpenBot ? (
                  <Button variant="outline" size="xs" onClick={() => onOpenBot(bot.id)}>
                    {t('bots.groups.switchAgent', 'Switch engine')}
                  </Button>
                ) : null}
              </li>
            ))}
          </ul>
        ) : (
          <div className="space-y-3 text-sm">
            {state.automations > 0 ? (
              <p>
                {t(
                  'settings.aiProviders.uninstallAutomations',
                  'Automations that use it: {{number}}. They stop until you install it again or pick another engine.',
                  { number: state.automations }
                )}
              </p>
            ) : null}
            {state.savedSignIn ? (
              <div className="flex items-start gap-2.5">
                <Checkbox
                  id={clearId}
                  className="mt-0.5"
                  checked={clearSignIn}
                  onCheckedChange={(checked) => setClearSignIn(checked === true)}
                />
                <label htmlFor={clearId} className="min-w-0 space-y-0.5">
                  <span className="block">
                    {t(
                      'settings.aiProviders.clearSignIn',
                      'Also clear the accounts and keys saved in Squad'
                    )}
                  </span>
                  <span className="block text-xs text-muted-foreground">
                    {t(
                      'settings.aiProviders.clearSignInHint',
                      'The sign-in of its own command line stays.'
                    )}
                  </span>
                </label>
              </div>
            ) : null}
          </div>
        )}
        <DialogFooter>
          <Button variant="outline" disabled={pending} onClick={onClose}>
            {bots.length > 0
              ? t('settings.aiProviders.close', 'Close')
              : t('settings.aiProviders.cancel', 'Cancel')}
          </Button>
          {bots.length > 0 ? null : (
            <Button variant="destructive" disabled={pending} onClick={() => void uninstall()}>
              {t('settings.aiProviders.uninstall', 'Uninstall')}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
