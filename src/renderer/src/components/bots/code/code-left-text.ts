import type { Translate } from '@/i18n/use-translate'
import type { CleanupCheckout } from '../../../../../shared/squad/cleanup-overview'

/** What a copy or worktree holds that is not merged, such as "2 commits not merged · 1 file not
 *  committed"; empty when nothing. */
export function codeLeftParts(
  left: { uncommitted: number; unmerged: number; localFiles: number },
  t: Translate
): string {
  const parts = [
    left.unmerged > 0
      ? t('bots.groups.deleteCodeUnmerged', '{{count}} commits not merged', {
          count: left.unmerged,
          defaultValue_one: '{{count}} commit not merged'
        })
      : null,
    left.uncommitted > 0
      ? t('bots.groups.deleteCodeUncommitted', '{{count}} files not committed', {
          count: left.uncommitted,
          defaultValue_one: '{{count}} file not committed'
        })
      : null,
    left.localFiles > 0
      ? t('bots.groups.deleteCodeLocal', '{{count}} local files that are only there', {
          count: left.localFiles,
          defaultValue_one: '{{count}} local file that is only there'
        })
      : null
  ]
  return parts.filter((part) => part !== null).join(' · ')
}

export const checkoutUnreadableText = (t: Translate): string =>
  t('cleanupPage.unreadable', 'Squad can’t tell what is in it')

/** The same for a folder that may not have been readable. `unmerged` null: it couldn't be told. */
export function checkoutLeftText(
  checkout: CleanupCheckout,
  unmerged: number | null,
  t: Translate
): string {
  const files = checkout.state === 'read' ? checkout : { uncommitted: 0, localFiles: 0 }
  return [
    codeLeftParts({ ...files, unmerged: unmerged ?? 0 }, t),
    checkout.state === 'unknown' || unmerged === null ? checkoutUnreadableText(t) : ''
  ]
    .filter(Boolean)
    .join(' · ')
}
