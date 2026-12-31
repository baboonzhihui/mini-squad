import { useAppStore } from '@/store/index'
import type { Translate } from '@/i18n/use-translate'
import type { TuiAgent } from '../../../../shared/agent-launch/catalog/tui-agent'
import { aiProviderUsageTargetId } from '../settings/ai-providers/ai-provider-sub-page'

/** The way from a provider's empty numbers to the switch that counts its tokens. */
export function openAiProviderUsageProps(
  id: TuiAgent,
  t: Translate
): { openProviderLabel: string; onOpenProvider: () => void } {
  return {
    openProviderLabel: t('stats.usage.openProvider', 'Turn on in AI providers'),
    onOpenProvider: () => {
      const { openSettingsTarget, openSettingsPage, statsHost } = useAppStore.getState()
      openSettingsTarget({
        pane: 'ai-providers',
        repoId: null,
        sectionId: aiProviderUsageTargetId(id),
        hostScope: statsHost
      })
      openSettingsPage()
    }
  }
}
