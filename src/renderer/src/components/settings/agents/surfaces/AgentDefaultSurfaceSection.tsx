import { useEffect, useId, type JSX } from 'react'
import { toast } from 'sonner'
import type { GlobalSettings } from '../../../../../../shared/settings/global-settings-types'
import type { AgentDefaultSurface } from '../../../../../../shared/native-chat/settings/native-chat-appearance-settings'
import { normalizeAgentDefaultSurface } from '../../../../../../shared/native-chat/settings/native-chat-providers'
import { useImmediateMutation } from '@/hooks/useImmediateMutation'
import { useMountedRef } from '@/hooks/useMountedRef'
import { useTranslate } from '@/i18n/use-translate'
import { useAppStore } from '@/store/index'
import { AGENT_DEFAULT_SURFACE_SECTION_ID } from '../agents-search'
import { SettingsRow } from '../../form-controls/SettingsFormControls'
import { SettingsSegmentedControl } from '../../form-controls/SettingsSegmentedControl'
import { SettingsGroup } from '../../section-layout/SettingsGroup'
import { Button } from '../../../ui/button'
import { saveAgentDefaultSurface } from '../../../../lib/agent-session/launch/native-chat-provider-choice'
import type { SettingsHostScope } from '../../host-scope/settings-host-scope'
import { LOCAL_SETTINGS_HOST_SCOPE } from '../../host-scope/settings-host-scope'
import {
  getHostSettingUnsupportedNote,
  getHostSettingUpdateFailedMessage,
  useHostSetting,
  useSettingsHostLabel
} from '../../host-scope/use-host-setting'
import {
  agentSettingsSaveFailed,
  showKeptSurfaceNotice,
  type KeptSurfaceWriter
} from './kept-surface-notice'

/** Settings-owned notice: only while mounted, and dismissed when Settings unmounts. */
function useKeptSurfaceNotice(): (surface: AgentDefaultSurface, writer: KeptSurfaceWriter) => void {
  const id = useId()
  const mounted = useMountedRef()
  useEffect(
    () => () => {
      toast.dismiss(id)
    },
    [id]
  )
  return (surface, writer) => {
    if (mounted.current) {
      showKeptSurfaceNotice({ id, surface, writer })
    }
  }
}

/** The picked host's default surface; on This computer, agents set on their own page keep their choice. */
export function AgentDefaultSurfaceSection({
  settings,
  hostScope = LOCAL_SETTINGS_HOST_SCOPE,
  presentation
}: {
  settings: GlobalSettings
  /** A server's value only decides the agents that server starts itself. */
  hostScope?: SettingsHostScope
  /** `row`: among the settings every provider shares; `switch`: the Chat page's own card. */
  presentation: 'row' | 'switch'
}): JSX.Element {
  const t = useTranslate()
  const notify = useKeptSurfaceNotice()
  const updateSettings = useAppStore((s) => s.updateSettingsOrThrow)
  const mutation = useImmediateMutation()
  const hostLabel = useSettingsHostLabel(hostScope.target)
  const hostSurface = useHostSetting({
    owner: hostScope.target,
    settingKey: 'agentDefaultSurface',
    localSettings: settings,
    updateLocalSettings: updateSettings,
    updateFailedMessage: getHostSettingUpdateFailedMessage(hostLabel, t)
  })
  const onServer = hostScope.target.kind === 'environment'
  const serverReady = hostScope.available && hostSurface.setting.state === 'ready'
  const pending = mutation.isPending('default-surface') || (onServer && !serverReady)
  const surface = onServer
    ? hostSurface.setting.state === 'ready'
      ? hostSurface.setting.value
      : null
    : normalizeAgentDefaultSurface(settings.agentDefaultSurface)
  const title = t('settings.agents.defaultSurfaceTitle', 'Open agents as')
  const choose = (next: AgentDefaultSurface): void => {
    if (onServer) {
      void hostSurface.update(next)
      return
    }
    const writer = { fallbackSettings: settings, updateSettings }
    void mutation.run('default-surface', {
      mutate: () => saveAgentDefaultSurface({ surface: next, ...writer }),
      onSuccess: () => {
        notify(next, writer)
      },
      onError: agentSettingsSaveFailed
    })
  }
  if (presentation === 'switch') {
    return (
      <SettingsGroup>
        <SettingsRow
          label={
            <span className="text-lg font-semibold">
              {surface === 'chat'
                ? t('settings.chat.launch.on', 'Chat UI is on')
                : t('settings.chat.launch.off', 'Chat UI is off')}
            </span>
          }
          description={
            surface === 'chat'
              ? t(
                  'settings.chat.launch.chatDescription',
                  'New agents will launch in chat mode by default.'
                )
              : t(
                  'settings.chat.launch.cliDescription',
                  'New agents will launch as CLI by default.'
                )
          }
          control={
            <Button
              variant={surface === 'chat' ? 'outline' : 'default'}
              disabled={pending}
              onClick={() => choose(surface === 'chat' ? 'terminal' : 'chat')}
            >
              {surface === 'chat'
                ? t('settings.chat.launch.turnOff', 'Turn off')
                : t('settings.chat.launch.turnOn', 'Turn on')}
            </Button>
          }
        />
      </SettingsGroup>
    )
  }
  return (
    <SettingsRow
      id={AGENT_DEFAULT_SURFACE_SECTION_ID}
      label={title}
      description={
        !onServer
          ? t(
              'settings.agents.defaultSurfaceDescription',
              'The default for agents on this computer.'
            )
          : hostSurface.setting.state === 'unsupported'
            ? getHostSettingUnsupportedNote(hostLabel, t)
            : t(
                'settings.agents.defaultSurfaceServerDescription',
                "The default for agents {{host}} starts itself, such as from its CLI or orchestration workers. Agents you open from this computer follow This computer's choice.",
                { host: hostLabel }
              )
      }
      control={
        <SettingsSegmentedControl
          ariaLabel={title}
          value={surface ?? ''}
          onChange={(next) => {
            if (next === 'chat' || next === 'terminal') {
              choose(next)
            }
          }}
          options={[
            {
              value: 'chat',
              label: t('settings.agents.defaultOpensAsChat', 'Chat'),
              disabled: pending
            },
            {
              value: 'terminal',
              label: t('settings.agents.defaultSurfaceTerminal', 'Terminal'),
              disabled: pending
            }
          ]}
        />
      }
    />
  )
}
