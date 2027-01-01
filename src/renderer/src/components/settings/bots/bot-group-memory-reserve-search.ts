import { translate } from '@/i18n/i18n'

export function getBotGroupMemoryReserveSearchEntry(): { title: string; description: string } {
  return {
    title: translate('settings.bots.groupMemoryReserve', 'Memory to keep free for you'),
    description: translate(
      'settings.bots.groupMemoryReserveDescription',
      'When free memory runs low, later group chats wait their turn and start by themselves. At least one group always keeps working, and messages you send start right away.'
    )
  }
}
