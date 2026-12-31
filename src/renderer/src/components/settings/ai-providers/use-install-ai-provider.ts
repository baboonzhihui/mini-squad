import { useState } from 'react'
import { toast } from 'sonner'
import { useTranslate } from '@/i18n/use-translate'
import { installAiProvider } from '@/runtime/ai-providers/ai-providers-client'
import type { TuiAgent } from '../../../../../shared/agent-launch/catalog/tui-agent'
import type { AiProvider } from '../../../../../shared/ai-providers/ai-provider-catalog'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'

/** Installs a provider on `target`, saying so when it can't; `pending` while it runs. */
export function useInstallAiProvider(target: RuntimeClientTarget): {
  pending: boolean
  install: (provider: Pick<AiProvider, 'id' | 'name'> & { agent?: TuiAgent }) => Promise<boolean>
} {
  const t = useTranslate()
  const [pending, setPending] = useState(false)
  return {
    pending,
    install: async ({ id, name, agent }) => {
      setPending(true)
      const installed = await installAiProvider(target, id, agent).then(
        () => true,
        (error: unknown) => {
          console.warn('[ai-providers] could not install', error)
          toast.error(
            t('settings.aiProviders.installFailed', 'Couldn’t install {{name}}. Try again.', {
              name
            })
          )
          return false
        }
      )
      setPending(false)
      return installed
    }
  }
}
