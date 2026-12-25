import { translate } from '@/i18n/i18n'

export function getAiAccessSearchEntry() {
  return {
    title: translate('aiAccess.settings.title', 'AI access'),
    description: translate(
      'aiAccess.settings.description',
      'A connected AI can take pictures of this window, including chats and terminals, and send them to its model. It cannot click or type here; it tests in a separate hidden Squad.'
    ),
    keywords: ['ai', 'mcp', 'screenshot', 'test', 'claude code', 'codex', '截图', '测试', '接入']
  }
}
