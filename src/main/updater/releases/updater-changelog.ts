import type { ChangelogData } from '../../../shared/updater/update-status-types'

// Squad does not fetch upstream Orca changelog data; update cards use the local release link.
export async function fetchChangelog(
  _incomingVersion: string,
  _localVersion: string
): Promise<ChangelogData | null> {
  return null
}
