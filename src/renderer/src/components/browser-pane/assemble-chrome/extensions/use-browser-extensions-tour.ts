import type { ContextualTourId } from '../../../../../../shared/feature-education/contextual-tours/contextual-tours'
import type { FeatureInteractionState } from '../../../../../../shared/feature-education/interactions/feature-interactions'

export type BrowserExtensionsTourEligibilityInput = {
  persistedUIReady: boolean
  extensionsEnabled: boolean
  seenIds: readonly ContextualTourId[]
  tourShownThisSession: boolean
  onboardingVisible: boolean
  autoEligible: boolean | null
  featureInteractions: FeatureInteractionState
  sessionStartedAt: number
}

export function shouldRequestBrowserExtensionsTour(
  _input: BrowserExtensionsTourEligibilityInput
): boolean {
  return false
}

export function useBrowserExtensionsTour(_enabled: boolean, _toolbarReady: boolean): void {}
