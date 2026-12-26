import { useLocalSearchParams } from 'expo-router'
import { View } from 'react-native'
import { ChevronLeft, Monitor } from 'lucide-react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { MobileStateView } from '../components/feedback/MobileStateView'
import { NavBar } from '../components/nav-bar/NavBar'
import { NavBarButton } from '../components/nav-bar/NavBarButton'
import { useMobileTranslation } from '../i18n/use-mobile-translation'
import { hostStackHostRoute } from '../navigation/host-stack-navigation'
import { useRouteHandoff } from '../navigation/route-handoff'
import { firstParam } from '../navigation/route-param-reader'
import { themedStyleSheet, useThemedStyles } from '../theme/themed-styles'

/** Blocks mobile entry into the Squad Manager's raw session until its phone page ships. */
export function MobileSquadManagerDesktopOnlyScreen() {
  const styles = useThemedStyles(stylesSheet)
  const t = useMobileTranslation()
  const router = useRouteHandoff()
  const insets = useSafeAreaInsets()
  const hostId = firstParam(useLocalSearchParams<{ hostId?: string | string[] }>().hostId)
  const goBack = () => {
    if (router.canGoBack()) {
      router.back()
    } else {
      router.replace(hostId ? hostStackHostRoute(hostId) : '/')
    }
  }
  return (
    <View style={[styles.screen, { paddingTop: insets.top, paddingBottom: insets.bottom }]}>
      <NavBar
        leading={
          <NavBarButton
            icon={ChevronLeft}
            accessibilityLabel={t('bots.groups.back', 'Back')}
            onPress={goBack}
          />
        }
        title={t('bots.squadManager.title', 'Squad Manager')}
      />
      <MobileStateView
        icon={Monitor}
        title={t('bots.squadManager.openOnDesktop', 'Please open Squad Manager on your computer.')}
        action={{ label: t('bots.groups.back', 'Back'), onPress: goBack }}
      />
    </View>
  )
}

const stylesSheet = themedStyleSheet((colors) => ({
  screen: {
    flex: 1,
    backgroundColor: colors.bgBase
  }
}))
