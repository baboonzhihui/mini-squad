import { expect, it } from 'vitest'
import { getDefaultPersistedState } from '../../../../shared/orca-profiles/constants'
import { normalizeLoadedUiState } from './normalize-loaded-ui-state'

it('defaults a hidden Squad bar to remaining once and preserves later usage choices', () => {
  const defaults = getDefaultPersistedState('/home/test')
  const load = (ui: typeof defaults.ui) =>
    normalizeLoadedUiState(
      { ...defaults, ui },
      defaults,
      defaults.onboarding,
      false,
      false,
      () => {}
    )
  const legacy = {
    ...defaults.ui,
    statusBarVisible: false,
    usagePercentageDisplay: 'used' as const
  }
  delete legacy._squadSidebarUsageV1Migrated
  const migrated = load(legacy)
  expect(migrated).toMatchObject({ statusBarVisible: false, usagePercentageDisplay: 'remaining' })
  expect(load({ ...migrated, usagePercentageDisplay: 'used' }).usagePercentageDisplay).toBe('used')
})
