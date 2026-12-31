import { isUsageProviderInstalled } from '../../../shared/ai-providers/ai-provider-installation'
import type { GlobalSettings } from '../../../shared/settings/global-settings-types'
import { DEFAULT_STATUS_BAR_ITEMS } from '../../../shared/status-bar/status-bar-defaults'
import type { StatusBarItem } from '../../../shared/ui-chrome/ui-chrome-types'
import type {
  GatedUsageProvider,
  ProviderUsagePolicy,
  ProviderUsagePolicyContext
} from '../../rate-limits/service/service-types'

type UsagePolicySettings = {
  disabledTuiAgents: GlobalSettings['disabledTuiAgents']
  geminiCliOAuthEnabled?: boolean
}

type UsagePolicyUI = {
  statusBarVisible?: boolean
  statusBarItems?: readonly StatusBarItem[]
}

/** Decide whether a host may poll a provider's usage from its provider's installation and visible surfaces. */
export function resolveProviderUsagePolicy(
  provider: GatedUsageProvider,
  settings: UsagePolicySettings,
  ui: UsagePolicyUI | undefined,
  context: ProviderUsagePolicyContext
): ProviderUsagePolicy {
  const statusBarVisible = ui?.statusBarVisible !== false
  const statusBarItems = ui?.statusBarItems ?? DEFAULT_STATUS_BAR_ITEMS
  const statusBarItemShown = statusBarItems.includes(provider)
  const usageSurfaceShown = context.hasPairedViewer || (statusBarVisible && statusBarItemShown)
  if (context.nativeChatPreview && !usageSurfaceShown) {
    return 'disabled'
  }
  if (!isUsageProviderInstalled(provider, settings.disabledTuiAgents)) {
    return 'disabled'
  }

  switch (provider) {
    case 'antigravity':
      // Unchecking the Antigravity status item is the user's opt-out; paired viewers must not override it.
      return statusBarItemShown && (context.hasPairedViewer || statusBarVisible)
        ? 'enabled'
        : 'disabled'
    case 'cursor':
      // Unchecking the Cursor status item is the user's opt-out.
      return statusBarItemShown ? 'enabled' : 'disabled'
    case 'gemini':
      return settings.geminiCliOAuthEnabled === true && usageSurfaceShown ? 'enabled' : 'disabled'
    case 'muse':
    case 'minimax':
    case 'deepseek':
      return usageSurfaceShown ? 'enabled' : 'disabled'
    default:
      return 'enabled'
  }
}
