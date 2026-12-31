import type { createStructuredAgentSessionRestartWitnesses } from './structured-agent-session-restart-witnesses'

export function restartWitnessDelegates(
  witnesses: ReturnType<typeof createStructuredAgentSessionRestartWitnesses>
) {
  return {
    adoptCrashCuts: witnesses.recordCrashCuts,
    passOverAutomatic: witnesses.passOverAutomatic,
    ...witnesses.cuts,
    beginTeardown: witnesses.begin,
    captureBeforeStop: witnesses.beforeStop,
    confirmStopped: witnesses.stopped,
    recordMarkers: witnesses.record
  }
}
