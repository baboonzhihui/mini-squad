import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { useTranslate } from '@/i18n/use-translate'
import { callRuntimeRpc } from '@/runtime/rpc/calls/runtime-rpc-call'
import { runtimeTargetEnvironmentId } from '@/runtime/rpc/targets/runtime-client-target'
import { onWorkspaceCleanupRunFinished } from '@/components/workspace-cleanup/events/workspace-cleanup-run-finished-window-event'
import type { GlobalSettings } from '../../../../../shared/settings/global-settings-types'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { errorMessage } from '../../../../../shared/errors/error-message'
import {
  getDefaultBotGroupCleanupPolicy,
  normalizeBotGroupCleanupPolicy,
  type BotGroupCleanupPolicy
} from '../../../../../shared/bots/bot-group-cleanup-policy'

export const CLEANUP_HOST_TIMEOUT_MS = 15_000

type HostSettings = { settings: Partial<GlobalSettings> }

export type GroupCleanupPolicyState = {
  /** Null until read, or on a host too old to have one. */
  policy: BotGroupCleanupPolicy | null
  saving: boolean
  savePolicy: (policy: BotGroupCleanupPolicy) => Promise<void>
}

/** A count that rises each time the host's cleanup runner finishes. */
export function useWorkspaceCleanupRunRevision(owner: RuntimeClientTarget): number {
  const ownerKey = runtimeTargetEnvironmentId(owner) ?? 'local'
  const [revision, setRevision] = useState(0)
  useEffect(
    () =>
      onWorkspaceCleanupRunFinished((detail) => {
        if ((detail.environmentId ?? 'local') === ownerKey) {
          setRevision((value) => value + 1)
        }
      }),
    [ownerKey]
  )
  return revision
}

/** After how many days the host archives a group, and deletes an archived one. */
export function useGroupCleanupPolicy(
  owner: RuntimeClientTarget,
  localSettings: GlobalSettings | null,
  updateLocalSettings: (updates: Partial<GlobalSettings>) => Promise<void> | void
): GroupCleanupPolicyState {
  const t = useTranslate()
  const environmentId = runtimeTargetEnvironmentId(owner)
  const revision = useWorkspaceCleanupRunRevision(owner)
  const [saving, setSaving] = useState(false)
  const [remotePolicy, setRemotePolicy] = useState<{
    environmentId: string
    policy: BotGroupCleanupPolicy | 'unsupported'
  } | null>(null)

  useEffect(() => {
    if (!environmentId) {
      return
    }
    let current = true
    void callRuntimeRpc<HostSettings>(
      { kind: 'environment', environmentId },
      'settings.get',
      undefined,
      { timeoutMs: CLEANUP_HOST_TIMEOUT_MS }
    ).then(
      (result) => {
        if (!current) {
          return
        }
        setRemotePolicy({
          environmentId,
          policy: result.settings.groupCleanupPolicy
            ? normalizeBotGroupCleanupPolicy(result.settings.groupCleanupPolicy)
            : 'unsupported'
        })
      },
      () => {
        if (current) {
          setRemotePolicy({ environmentId, policy: 'unsupported' })
        }
      }
    )
    return () => {
      current = false
    }
  }, [environmentId, revision])

  const policy: BotGroupCleanupPolicy | null = environmentId
    ? remotePolicy?.environmentId === environmentId && remotePolicy.policy !== 'unsupported'
      ? remotePolicy.policy
      : null
    : localSettings
      ? normalizeBotGroupCleanupPolicy(localSettings.groupCleanupPolicy)
      : getDefaultBotGroupCleanupPolicy()

  const savePolicy = useCallback(
    async (nextPolicy: BotGroupCleanupPolicy): Promise<void> => {
      setSaving(true)
      try {
        if (environmentId) {
          const result = await callRuntimeRpc<HostSettings>(
            { kind: 'environment', environmentId },
            'settings.update',
            { groupCleanupPolicy: nextPolicy },
            { timeoutMs: CLEANUP_HOST_TIMEOUT_MS }
          )
          setRemotePolicy({
            environmentId,
            policy: normalizeBotGroupCleanupPolicy(result.settings.groupCleanupPolicy)
          })
        } else {
          await updateLocalSettings({ groupCleanupPolicy: nextPolicy })
        }
      } catch (error) {
        toast.error(
          t(
            'components.settings.workspaceCleanup.groupPolicy.updateFailed',
            "Couldn't save group cleanup settings."
          ),
          { description: errorMessage(error) }
        )
      }
      setSaving(false)
    },
    [environmentId, t, updateLocalSettings]
  )

  return { policy, saving, savePolicy }
}
