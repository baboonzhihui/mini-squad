import { expect, type Page } from '@stablyai/playwright-test'

// Scope to the sidebar because Landing renders another Add project button when no workspace is open.
function sidebarHeaderActions(page: Page) {
  return page.locator('[data-sidebar-header-actions]')
}

export async function openSidebarProjectMenu(page: Page): Promise<void> {
  await sidebarHeaderActions(page).getByRole('button', { name: 'Add project', exact: true }).click()
  await expect(page.getByRole('menu', { name: 'Add project' })).toBeVisible()
}

export async function openSidebarWorkspaceComposer(page: Page): Promise<void> {
  // A project row's buttons show on hover or focus.
  const createButton = page.getByRole('button', { name: /^Create in / }).first()
  await createButton.focus()
  await createButton.press('Enter')
  await page.getByRole('menuitem', { name: 'New workspace', exact: true }).click()
}
