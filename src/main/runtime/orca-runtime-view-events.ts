import { announceAgentCliUpdatesFinished } from '../agent-cli-update/agent-cli-update-events'
import { publishNativeChatPreferenceChanges } from './agent-session/launch/runtime-native-chat-preference-events'
import { publishSettingsChanges } from './client/settings/runtime-settings-change-events'
import { publishWorkspaceViewChanges } from './client/settings/runtime-workspace-view-change-events'
import { publishBotViewChanges } from '../bots/bot-view-change-publication'
import { publishEveryonesActivityMarkChanges } from './client/activity-marks/teammate-activity-marks'

import type { RuntimeStore } from './construction/runtime-store-contract'
export function publishRuntimeViewEvents(
  store: RuntimeStore | null,
  runtime: Parameters<typeof publishBotViewChanges>[1],
  emit: Parameters<typeof publishWorkspaceViewChanges>[1]
) {
  publishWorkspaceViewChanges(store, emit)
  publishBotViewChanges(store, runtime)
  publishNativeChatPreferenceChanges(store, emit)
  publishSettingsChanges(store, emit)
  publishEveryonesActivityMarkChanges(store, emit)
  announceAgentCliUpdatesFinished(emit)
}
