// What bots do on the host's automation scheduler: its minute tick, while it runs.
import type { AutomationService } from '../automations/automation-service'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'

/** Tidy-ups, usage-limit waits and Waiting items' check-backs. */
export function bindBotsToAutomations(
  service: Pick<AutomationService, 'onTick'>,
  runtime: OrcaRuntimeService
): void {
  let tidyUpLoaded = false
  const hasEnabledBots = (): boolean => runtime.bots.enabled() && runtime.bots.list().length > 0
  const hasMemoryToTidy = (): boolean => runtime.bots.enabled() && runtime.bots.listAll().length > 0
  const convertRoleTemplates = (): void => {
    if (runtime.bots.enabled()) {
      void import('../squad/squad-roles-to-bots')
        .then(({ squadRolesToBots }) => squadRolesToBots(runtime))
        .catch((error: unknown) =>
          console.warn('[squad] could not turn role templates into bots:', error)
        )
    }
  }
  // At start, before a new owner's first bot could pass for an earlier install's.
  convertRoleTemplates()
  // Deferred so a failure here, even building a runner, never stops the scheduler's own tick.
  service.onTick = () => {
    convertRoleTemplates()
    if (tidyUpLoaded || hasMemoryToTidy()) {
      void import('./bot-memory-tidy-up-runtime')
        .then(({ runtimeTidyUpRunner }) => {
          tidyUpLoaded = true
          return runtimeTidyUpRunner(runtime).tick()
        })
        .catch((error: unknown) => console.warn('[bots] tidy-up tick failed', error))
    }
    // A usage-limit wait whose reset passed with no continue scheduled ends on this minute.
    void Promise.resolve()
      .then(() => runtime.botItems.usageLimitTick(Date.now()))
      .catch((error: unknown) => console.warn('[bots] usage-limit tick failed', error))
    // Note-only Waiting items past 3 days check back once (throttled & idle-sleeping in BotItemsHost).
    if (hasEnabledBots()) {
      void Promise.resolve()
        .then(() => runtime.botItems.waitingCheckBackTick(Date.now()))
        .catch((error: unknown) => console.warn('[bots] waiting check-back tick failed', error))
    }
  }
}
