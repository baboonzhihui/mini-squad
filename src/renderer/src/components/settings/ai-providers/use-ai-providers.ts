import { useCallback, useEffect, useRef, useState } from 'react'
import { onAiProvidersChanged, readAiProviders } from '@/runtime/ai-providers/ai-providers-client'
import { runtimeTargetEnvironmentId } from '@/runtime/rpc/targets/runtime-client-target'
import { useAppStore } from '@/store/index'
import type { AiProviderState } from '../../../../../shared/ai-providers/ai-provider-installation'
import { AI_PROVIDERS } from '../../../../../shared/ai-providers/ai-provider-catalog'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'

export type AiProvidersRead =
  | { kind: 'loading' }
  | { kind: 'failed' }
  /** `canChange` is off on a host too old to install or uninstall: everything shows as installed. */
  | { kind: 'ready'; providers: readonly AiProviderState[]; canChange: boolean }

const EVERY_PROVIDER: readonly AiProviderState[] = AI_PROVIDERS.map(({ id }) => ({
  id,
  installed: true,
  bots: [],
  automations: 0,
  savedSignIn: false
}))

/** The host's AI providers, read again when this window or its settings change one. */
export function useAiProviders(target: RuntimeClientTarget): {
  read: AiProvidersRead
  refresh: () => void
} {
  const environmentId = runtimeTargetEnvironmentId(target)
  const [answer, setAnswer] = useState<{ host: string | null; read: AiProvidersRead }>({
    host: environmentId,
    read: { kind: 'loading' }
  })
  const latest = useRef(0)
  const refresh = useCallback(() => {
    const request = ++latest.current
    const host: RuntimeClientTarget = environmentId
      ? { kind: 'environment', environmentId }
      : { kind: 'local' }
    const settle = (read: AiProvidersRead): void => {
      if (request === latest.current) {
        setAnswer({ host: environmentId, read })
      }
    }
    readAiProviders(host).then(
      (reply) =>
        settle(
          reply
            ? { kind: 'ready', providers: reply.providers, canChange: true }
            : { kind: 'ready', providers: EVERY_PROVIDER, canChange: false }
        ),
      (error: unknown) => {
        console.warn('[ai-providers] could not read the providers', error)
        settle({ kind: 'failed' })
      }
    )
  }, [environmentId])
  const disabled = useAppStore((state) => state.settings?.disabledTuiAgents)
  const accounts = useAppStore(
    (state) =>
      (state.settings?.claudeManagedAccounts.length ?? 0) +
      (state.settings?.codexManagedAccounts.length ?? 0)
  )
  useEffect(() => refresh(), [refresh, disabled, accounts])
  useEffect(() => onAiProvidersChanged(refresh), [refresh])
  return { read: answer.host === environmentId ? answer.read : { kind: 'loading' }, refresh }
}
