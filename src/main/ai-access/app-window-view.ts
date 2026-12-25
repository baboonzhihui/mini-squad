// The desktop window as AI access reads it. The desktop app installs it; a host with no window has none.
import type {
  AppWindowAction,
  AppWindowActionResult,
  AppWindowActivity,
  AppWindowRegion,
  AppWindowScreenshot,
  AppWindowSnapshot,
  AppWindowStatus
} from '../../shared/ai-access/ai-access-contract'

export type AppWindowView = {
  isEnabled: () => boolean
  status: () => AppWindowStatus
  screenshot: (region?: AppWindowRegion) => Promise<AppWindowScreenshot>
  snapshot: () => Promise<AppWindowSnapshot>
  activity: (since?: number) => AppWindowActivity
  /** Resolves false when the text did not appear, or go, in time. */
  waitForText: (text: string, gone: boolean, timeoutMs: number) => Promise<boolean>
  act: (action: AppWindowAction) => Promise<AppWindowActionResult>
}

let installed: AppWindowView | null = null

export function installAppWindowView(view: AppWindowView | null): void {
  installed = view
}

export function requireAppWindowView(): AppWindowView {
  if (!installed) {
    throw new Error('This Squad has no desktop window.')
  }
  if (!installed.isEnabled()) {
    throw new Error('AI access is off. Its owner can turn it on in Settings › General › AI access.')
  }
  return installed
}

/** Input only ever reaches a Squad started for testing, never the window someone is using. */
export function requireTestAppWindowView(): AppWindowView {
  const view = requireAppWindowView()
  if (!view.status().testInstance) {
    throw new Error('This is the Squad in use, which AI access only looks at. Use the test window.')
  }
  return view
}
