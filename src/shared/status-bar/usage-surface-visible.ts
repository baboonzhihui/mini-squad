export function isUsageSurfaceVisible(
  statusBarVisible: boolean | undefined,
  sidebarOpen: boolean
): boolean {
  return statusBarVisible !== false || sidebarOpen
}
