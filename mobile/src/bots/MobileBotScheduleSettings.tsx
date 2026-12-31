// Settings' Schedule: Memory upkeep and its pages.
import { useState, type ReactNode } from 'react'
import { botTidyUp, type BotTidyUp } from '../../../src/shared/bots/bot-tidy-up'
import { tidyUpSupported } from '../../../src/shared/bot-types'
import type { BotUpdateParams } from '../../../src/shared/rpc-contract/bots-params'
import { SheetHeader } from '../components/nav-bar/SheetHeader'
import { DrillRow } from '../host-screen/workspace-options/workspace-option-rows'
import { intlLocaleFor } from '../i18n/ui-intl-locale'
import { useMobileTranslation, useMobileUiLocale } from '../i18n/use-mobile-translation'
import { useBackClaim } from '../navigation/use-back-claim'
import { PushLevels } from '../components/bottom-drawer/BottomDrawer'
import type { RpcClient } from '../transport/rpc/rpc-client-contract'
import { tidyUpLine } from './bot-settings-lines'
import type { SettingsFeature, SettingsRootPage } from './MobileBotSettingsRoot'
import { MobileTidyUpPage, MobileTidyUpSection, type TidyUpPage } from './MobileBotTidyUp'
import { useMobileBotTidyUp } from './use-mobile-bot-tidy-up'
import type { RouteBot } from './use-route-bot'

export function useBotScheduleSettings(
  settings: {
    client: RpcClient | null
    routeBot: RouteBot
    showToast: (message: string, durationMs?: number) => void
    online: boolean
  },
  context: {
    banner: ReactNode
    /** A save is in flight, or the host is offline. */
    locked: boolean
    page: SettingsRootPage | null
    setPage: (page: SettingsRootPage | null) => void
    save: (updates: BotUpdateParams['updates']) => Promise<boolean>
  }
): SettingsFeature {
  const t = useMobileTranslation()
  const intlLocale = intlLocaleFor(useMobileUiLocale())
  const { bot, reads } = settings.routeBot
  const { banner, locked, page, setPage, save } = context
  // A page drilled into from Memory upkeep; its Back returns there.
  const [tidyPage, setTidyPage] = useState<TidyUpPage | null>(null)
  // A drilled-into page claims Back itself.
  useBackClaim(
    page === 'tidy-up' && !tidyPage
      ? () => {
          setPage(null)
          return true
        }
      : null
  )
  const tidyUp = useMobileBotTidyUp(settings.client, bot.id, reads, settings.showToast)
  if (!tidyUpSupported(bot.agent)) {
    return { rows: [], page: null }
  }
  const saveTidyUp = (change: Partial<BotTidyUp>) => void save({ tidyUp: change })
  const backToSettings = {
    label: t('bots.lookAround.back', 'Back to Settings'),
    onPress: () => setPage(null)
  }
  const rows: SettingsFeature['rows'] = [
    {
      key: 'tidy-up',
      group: 'schedule',
      node: (
        <DrillRow
          label={t('bots.tidyUp.title', 'Memory upkeep')}
          value={tidyUpLine(botTidyUp(bot), tidyUp.view?.last?.at, t, intlLocale)}
          detail
          onPress={() => setPage('tidy-up')}
        />
      )
    }
  ]
  if (page === 'tidy-up') {
    return {
      rows,
      page: (
        <PushLevels level={tidyPage ?? 'tidy-up'} depth={tidyPage ? 1 : 0}>
          {tidyPage ? (
            <MobileTidyUpPage
              page={tidyPage}
              bot={bot}
              view={tidyUp.view}
              busy={tidyUp.busy}
              disabled={!settings.online}
              banner={banner}
              save={saveTidyUp}
              onUndo={tidyUp.undo}
              onBack={() => setTidyPage(null)}
            />
          ) : (
            <>
              <SheetHeader
                title={t('bots.tidyUp.title', 'Memory upkeep')}
                onBack={backToSettings}
              />
              {banner}
              <MobileTidyUpSection
                bot={bot}
                view={tidyUp.view}
                disabled={locked || tidyUp.busy}
                save={saveTidyUp}
                onOpen={setTidyPage}
                onTidyNow={tidyUp.tidyNow}
              />
            </>
          )}
        </PushLevels>
      )
    }
  }
  return { rows, page: null }
}
