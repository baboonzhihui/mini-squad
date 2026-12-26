import { toast } from 'sonner'
import {
  SQUAD_MCP_SERVER_NAME,
  squadMcpServer
} from '../../../../shared/ai-access/claude-code-connection'
import type { GlobalSettings } from '../../../../shared/settings/global-settings-types'
import { useTranslate } from '@/i18n/use-translate'
import { Button } from '../ui/button'
import { SettingsSwitchRow } from '../settings/form-controls/SettingsFormControls'
import { SearchableSetting } from '../settings/section-layout/SearchableSetting'
import { SettingsGroup } from '../settings/section-layout/SettingsGroup'
import { ClaudeCodeConnectionRow } from './ClaudeCodeConnectionRow'
import { getAiAccessSearchEntry } from './ai-access-search'

async function readMcpConfig(): Promise<string> {
  const server = squadMcpServer(await window.api.cli.getInstallStatus())
  return JSON.stringify({ mcpServers: { [SQUAD_MCP_SERVER_NAME]: server } }, null, 2)
}

export function AiAccessSettings({
  settings,
  updateSettings
}: {
  settings: GlobalSettings
  updateSettings: (updates: Partial<GlobalSettings>) => void
}): React.JSX.Element {
  const t = useTranslate()
  const entry = getAiAccessSearchEntry()
  const enabled = settings.aiAccessEnabled !== false
  const copyConfig = async (): Promise<void> => {
    try {
      await window.api.ui.writeClipboardText(await readMcpConfig())
      toast.success(t('aiAccess.settings.copied', 'MCP configuration copied'))
    } catch (error) {
      toast.error(error instanceof Error ? error.message : String(error))
    }
  }
  return (
    <SettingsGroup title={entry.title}>
      <SearchableSetting {...entry} id="general-ai-access">
        <SettingsSwitchRow
          label={t('aiAccess.settings.enable', 'Let AI see this window and test Squad')}
          description={entry.description}
          checked={enabled}
          onChange={() => updateSettings({ aiAccessEnabled: !enabled })}
        />
      </SearchableSetting>
      {enabled ? (
        <SettingsSwitchRow
          label={t('aiAccess.settings.control', 'Let AI operate this Squad')}
          description={t(
            'aiAccess.settings.controlDescription',
            'For development and testing. Any AI on this computer that connects to Squad can click and type here, start chats and groups, and send messages as you, without asking each time. Turn it off when you are done.'
          )}
          checked={settings.aiAccessControl === true}
          onChange={() => updateSettings({ aiAccessControl: settings.aiAccessControl !== true })}
        />
      ) : null}
      {enabled ? <ClaudeCodeConnectionRow /> : null}
      {enabled ? (
        <div data-settings-row="" className="flex items-center justify-between gap-4 py-2">
          <div className="min-w-0 space-y-0.5">
            <p className="text-sm font-medium">
              {t('aiAccess.settings.connect', 'Connect another AI')}
            </p>
            <p className="text-settings-detail text-muted-foreground">
              {t(
                'aiAccess.settings.connectDescription',
                'Add this to the MCP servers of Codex, Orca or another AI app.'
              )}
            </p>
          </div>
          <Button variant="outline" size="sm" onClick={() => void copyConfig()}>
            {t('aiAccess.settings.copy', 'Copy MCP configuration')}
          </Button>
        </div>
      ) : null}
    </SettingsGroup>
  )
}
