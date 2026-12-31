import { getDefaultBotGroupCleanupPolicy } from '../bots/bot-group-cleanup-policy'
import { getDefaultWorkspaceCleanupRules } from '../workspace-cleanup/workspace-cleanup-policy'
import type { GlobalSettings } from './global-settings-types'

export function buildDefaultCleanupSettings(): Pick<
  GlobalSettings,
  'workspaceCleanupPolicy' | 'groupCleanupPolicy'
> {
  return {
    workspaceCleanupPolicy: getDefaultWorkspaceCleanupRules(),
    groupCleanupPolicy: getDefaultBotGroupCleanupPolicy()
  }
}
