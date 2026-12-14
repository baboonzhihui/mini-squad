import {
  FEATURE_WALL_SETUP_STEPS,
  getFirstIncompleteFeatureWallSetupStepId,
  type FeatureWallSetupStepId
} from '../../../../../shared/feature-education/explore/feature-wall-setup-steps'

export type SettingsSetupGuideProgress = {
  ready: boolean
  doneCount: number
  total: number
  firstIncompleteStepId: FeatureWallSetupStepId | null
}

export function getSettingsSetupGuideProgress(progress: {
  ready: boolean
  stepDone: Partial<Record<FeatureWallSetupStepId, boolean>>
}): SettingsSetupGuideProgress {
  const doneCount = FEATURE_WALL_SETUP_STEPS.filter((step) => progress.stepDone[step.id]).length
  const firstIncompleteStepId =
    doneCount === FEATURE_WALL_SETUP_STEPS.length
      ? null
      : getFirstIncompleteFeatureWallSetupStepId(progress.stepDone)

  return {
    ready: progress.ready,
    doneCount,
    total: FEATURE_WALL_SETUP_STEPS.length,
    firstIncompleteStepId
  }
}

export function useSettingsSetupGuideProgress(
  _shouldRefreshCoreState: boolean
): SettingsSetupGuideProgress {
  return {
    ready: true,
    doneCount: FEATURE_WALL_SETUP_STEPS.length,
    total: FEATURE_WALL_SETUP_STEPS.length,
    firstIncompleteStepId: null
  }
}
