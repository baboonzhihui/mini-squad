// Finding and flashing the Bots section's rows for "Reveal current", by the attributes each row carries.
import type { SidebarBotsRevealTarget } from '../../../../shared/sidebar-list/sidebar-reveal-target'

export const FLASH_MS = 1500
const FLASH_CLASS = 'scroll-to-current-workspace-reveal-highlight'

function escapeAttribute(value: string): string {
  return typeof CSS !== 'undefined' && CSS.escape
    ? CSS.escape(value)
    : value.replace(/["\\]/g, '\\$&')
}

/** The bot's or group's own row. */
export function findBotsRevealRow(
  container: HTMLElement,
  target: SidebarBotsRevealTarget
): HTMLElement | null {
  return container.querySelector<HTMLElement>(
    `[data-bot-sidebar-entry="${escapeAttribute(target.entryKey)}"] [data-worktree-card-surface]`
  )
}

export function flashRevealedRow(element: HTMLElement): void {
  element.classList.remove(FLASH_CLASS)
  // Restarts the glow when the same row is revealed again.
  void element.offsetWidth
  element.classList.add(FLASH_CLASS)
  window.setTimeout(() => element.classList.remove(FLASH_CLASS), FLASH_MS)
}

export function clearRevealFlash(element: HTMLElement): void {
  element.classList.remove(FLASH_CLASS)
}

/** Puts the glow back on a row that re-rendered or remounted mid-glow; a no-op while it still has it. */
export function keepRevealFlash(element: HTMLElement): void {
  if (!element.classList.contains(FLASH_CLASS)) {
    element.classList.add(FLASH_CLASS)
  }
}
