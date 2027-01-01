import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { migrateBotGroupHomes } from './bot-group-home-migration'
import { settleStoredRoomMail } from './bot-group-remote-answers'
import { settleInterruptedArbitrations } from './bot-group-handoff-hold'
import { nameBotGroupMemberChats } from './bot-group-member-chat-names'
import { runtimeBotGroups } from './bot-group-runtime'

export function startBotGroupsSoon(runtime: OrcaRuntimeService, isCurrent: () => boolean): void {
  setTimeout(() => {
    const warn = (error: unknown) => console.warn('[bot-groups] start was cut short', error)
    try {
      if (!isCurrent()) {
        return
      }
      const groups = runtimeBotGroups(runtime)
      groups.store.migrateCleanupActivityTimers(Date.now())
      settleStoredRoomMail(groups)
      settleInterruptedArbitrations(groups)
      void import('./bot-group-copy')
        .then(({ resumeGroupCode }) => resumeGroupCode(groups))
        .catch(warn)
      void import('./bot-group-latest')
        .then(({ resumeBotGroupReplies }) => resumeBotGroupReplies(groups, isCurrent))
        .catch(warn)
      void migrateBotGroupHomes(groups)
        .catch(warn)
        .then(() => {
          if (isCurrent()) {
            groups.resumePending()
            groups.backgroundChecks.schedule()
            groups.finalChecks.schedule()
            for (const { id } of groups.store.listing()) {
              groups.hiddenWindows.schedule(id)
            }
          }
        })
        .catch(warn)
        .then(() =>
          isCurrent() ? nameBotGroupMemberChats(groups, undefined, { kept: true }) : undefined
        )
        .catch(warn)
    } catch (error) {
      warn(error)
    }
  }, 0).unref()
}
