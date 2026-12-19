import type { ChatUiLaunchTipAudience } from '../../../../shared/feature-education/chat-ui-launch-tip-audience'
import type { PersistedState } from '../../../../shared/orca-profiles/persisted-state-types'
import type { OnboardingAgentSurfaceCohort } from '../../../../shared/telemetry/telemetry-settings-types'
import type { StoreRuntimeState } from '../store-runtime-state'
import type { LoadedCohortMigrationOperations } from './loaded-cohort-migrations'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Migrates existing Orca profiles once onto the Squad single-sidebar shell while preserving subsequent user overrides. */
export function migrateSquadShellLayoutV1(
  state: PersistedState,
  savedProfile: unknown,
  runtime: Pick<StoreRuntimeState, 'loadNeedsSave'>
): PersistedState {
  if (
    isRecord(savedProfile) &&
    isRecord(savedProfile.ui) &&
    savedProfile.ui._squadShellV1Migrated === true
  ) {
    return state
  }
  runtime.loadNeedsSave = true
  return {
    ...state,
    settings: {
      ...state.settings,
      experimentalAppRail: false,
      experimentalActivityCenter: false,
      showMobileButton: true
    },
    ui: {
      ...state.ui,
      statusBarVisible: false,
      _squadShellV1Migrated: true
    }
  }
}

/** Hides default branch and synthetic folder root rows once for existing profiles while preserving later overrides. */
export function migrateSquadEmptyProjectDefaultV1(
  state: PersistedState,
  savedProfile: unknown,
  runtime: Pick<StoreRuntimeState, 'loadNeedsSave'>
): PersistedState {
  if (
    isRecord(savedProfile) &&
    isRecord(savedProfile.ui) &&
    savedProfile.ui._squadEmptyProjectDefaultV1Migrated === true
  ) {
    return state
  }
  runtime.loadNeedsSave = true
  return {
    ...state,
    ui: {
      ...state.ui,
      hideDefaultBranchWorkspace: true,
      _squadEmptyProjectDefaultV1Migrated: true
    }
  }
}

export function applyLoadedProfileCohortMigrations(params: {
  cohorts: LoadedCohortMigrationOperations
  runtime: Pick<StoreRuntimeState, 'loadNeedsSave'>
  current: PersistedState
  parsed: (PersistedState & { experimentalNativeChat?: unknown }) | undefined
  rawSavedProfile: unknown
  fileExistedOnLoad: boolean
  audience: ChatUiLaunchTipAudience
  assignOnboardingAgentSurfaceCohort?: () => OnboardingAgentSurfaceCohort
}): PersistedState {
  const {
    cohorts,
    runtime,
    current,
    parsed,
    rawSavedProfile,
    fileExistedOnLoad,
    audience,
    assignOnboardingAgentSurfaceCohort
  } = params
  const carried = cohorts.carryChatUiChoices(
    cohorts.seedDeleteOrcaChatsWithWorkspace(
      cohorts.keepMobileButtonForExistingProfiles(
        cohorts.keepAppRailAndActivityCenterOffForExistingProfiles(
          cohorts.seedWorktreeCardStyle(
            cohorts.keepResumeOnRestartOffForExistingProfiles(
              cohorts.migrateTelemetry(
                current,
                fileExistedOnLoad,
                assignOnboardingAgentSurfaceCohort
              ),
              parsed
            ),
            rawSavedProfile
          ),
          rawSavedProfile
        ),
        rawSavedProfile
      ),
      rawSavedProfile
    ),
    parsed,
    audience
  )
  return migrateSquadEmptyProjectDefaultV1(
    migrateSquadShellLayoutV1(
      { ...carried, chatUiLaunchTipAudience: audience },
      rawSavedProfile,
      runtime
    ),
    rawSavedProfile,
    runtime
  )
}
