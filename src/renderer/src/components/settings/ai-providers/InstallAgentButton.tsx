import { Button } from '@/components/ui/button'
import { useTranslate } from '@/i18n/use-translate'
import type { TuiAgent } from '../../../../../shared/agent-launch/catalog/tui-agent'
import { tuiAgentDisplayName } from '../../../../../shared/agent-launch/catalog/tui-agent-display-names'
import { aiProviderOfAgent } from '../../../../../shared/ai-providers/ai-provider-catalog'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'
import { useInstallAiProvider } from './use-install-ai-provider'

/** Installs an agent right where something set to it can't run. */
export function InstallAgentButton({
  agent,
  target,
  variant = 'outline'
}: {
  agent: TuiAgent
  target: RuntimeClientTarget
  variant?: 'outline' | 'ghost'
}): React.JSX.Element | null {
  const t = useTranslate()
  const { install, pending } = useInstallAiProvider(target)
  const provider = aiProviderOfAgent(agent)
  const name = tuiAgentDisplayName(agent)
  return provider && name ? (
    <Button
      type="button"
      variant={variant}
      size="xs"
      disabled={pending}
      onClick={() => void install({ id: provider.id, name, agent })}
    >
      {t('settings.aiProviders.installNamed', 'Install {{name}}', { name })}
    </Button>
  ) : null
}
