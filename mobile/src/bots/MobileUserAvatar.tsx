import { createContext, useContext } from 'react'
import { Image, View } from 'react-native'
import { UserRound } from 'lucide-react-native'
import { themedStyleSheet, useThemedStyles } from '../theme/themed-styles'
import { useMobileColors } from '../theme/use-mobile-color-scheme'

/** The user's own picture as a data URL; null draws the default icon. */
export const MobileUserAvatarContext = createContext<string | null>(null)

/** The user beside their own messages: round, where a bot's picture is a rounded square. */
export function MobileUserAvatar({ size = 24 }: { size?: number }) {
  const styles = useThemedStyles(stylesSheet)
  const colors = useMobileColors()
  const uri = useContext(MobileUserAvatarContext)
  const frame = { width: size, height: size, borderRadius: size / 2 }
  return uri ? (
    <Image source={{ uri }} style={[styles.frame, frame]} accessibilityIgnoresInvertColors />
  ) : (
    <View style={[styles.frame, frame]}>
      <UserRound size={Math.round(size * 0.6)} color={colors.textSecondary} strokeWidth={2.2} />
    </View>
  )
}

const stylesSheet = themedStyleSheet((colors) => ({
  frame: {
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.bgRaised,
    overflow: 'hidden'
  }
}))
