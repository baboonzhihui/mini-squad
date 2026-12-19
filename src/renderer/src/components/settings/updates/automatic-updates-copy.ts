import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import type { AutomaticUpdateMode } from '../../../../../shared/updater/automatic-update-mode'

export function getAutomaticUpdatesSettingCopy(t: Translate = translate) {
  return {
    title: t('settings.automaticUpdates.title', 'Update behavior'),
    description: t(
      'settings.automaticUpdates.description',
      'Choose whether Squad stays off, checks in the background, or downloads updates automatically.'
    )
  }
}

export function getAutomaticUpdateModeLabel(
  mode: AutomaticUpdateMode,
  t: Translate = translate
): string {
  switch (mode) {
    case 'off':
      return t('settings.automaticUpdates.modeOff', 'Off')
    case 'notify':
      return t('settings.automaticUpdates.modeNotify', 'Check')
    case 'auto':
      return t('settings.automaticUpdates.modeAuto', 'Auto')
  }
}

export function getAutomaticUpdateModeDescription(
  mode: AutomaticUpdateMode,
  t: Translate = translate
): string {
  switch (mode) {
    case 'off':
      return t(
        'settings.automaticUpdates.modeOffDescription',
        'No background checks. Check manually anytime.'
      )
    case 'notify':
      return t(
        'settings.automaticUpdates.modeNotifyDescription',
        'Checks in the background and notifies you when an update is ready.'
      )
    case 'auto':
      return t(
        'settings.automaticUpdates.modeAutoDescription',
        'Downloads updates automatically and asks you to restart; closing Squad normally also installs them.'
      )
  }
}
