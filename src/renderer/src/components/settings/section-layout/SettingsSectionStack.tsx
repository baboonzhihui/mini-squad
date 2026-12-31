import type { ReactElement } from 'react'

// Render sections by their own keys, not filtered index, so query edits cannot remount surviving sections and lose drafts or repeat loads.
export function SettingsSectionStack({
  sections
}: {
  sections: readonly (ReactElement | null)[]
}): ReactElement | null {
  const shown = sections.filter((section) => section !== null)
  return shown.length > 0 ? <div className="space-y-8">{shown}</div> : null
}
