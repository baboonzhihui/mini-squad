import { useLocalSearchParams } from 'expo-router'
import { View } from 'react-native'
import {
  isSquadManagerNotificationPaneKey,
  SQUAD_MANAGER_NOTIFICATION_PANE_KEY
} from '../../../src/shared/bots/bot-notification-pane-keys'
import { MobileSquadManagerDesktopOnlyScreen } from '../bots/MobileSquadManagerDesktopOnlyScreen'
import { MobileStateView } from '../components/feedback/MobileStateView'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { firstParam } from '../navigation/route-param-reader'
import { MobileSessionSurface } from './MobileSessionSurface'
import { stylesSheet } from './mobile-session-styles'
import { useMobileSessionController } from './use-mobile-session-controller'
import { useThemedStyles } from '../theme/themed-styles'

// Keep the screen importable by the page; native route modules mount the shell.
export function MobileSessionRouteScreen() {
  const params = useLocalSearchParams<{
    paneKey?: string | string[]
    worktreeId?: string | string[]
  }>()
  const paneKey = firstParam(params.paneKey)
  const worktreeId = firstParam(params.worktreeId)
  if (
    isSquadManagerNotificationPaneKey(paneKey) ||
    worktreeId === SQUAD_MANAGER_NOTIFICATION_PANE_KEY
  ) {
    return <MobileSquadManagerDesktopOnlyScreen />
  }
  return <MobileSessionActiveRouteScreen />
}

function MobileSessionActiveRouteScreen() {
  const styles = useThemedStyles(stylesSheet)
  const t = useMobileTranslation()
  const controller = useMobileSessionController()
  if (controller.worktreeSystemBotRole === 'squad-manager') {
    return <MobileSquadManagerDesktopOnlyScreen />
  }
  // Readiness stays true on refocus so returning from Settings preserves mounted panes.
  if (
    (controller.isFolderWorkspaceRoute &&
      controller.connState === 'connected' &&
      controller.worktreeResolution === 'unknown' &&
      !controller.worktreeProbeSettled) ||
    !controller.terminalPreferencesReady ||
    !controller.accessoryPreferencesReady ||
    !controller.nativeChatController.sessionViewReady
  ) {
    return (
      <View style={styles.container}>
        <MobileStateView
          loading
          title={t('session.routeScreen.openingWorkspace', 'Opening workspace')}
        />
      </View>
    )
  }
  return <MobileSessionSurface controller={controller} />
}
