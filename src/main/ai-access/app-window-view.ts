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
  /** Shows its owner that an AI did something here other than through the window. */
  noteActed: () => void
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

/** The Squad in use takes input only while its owner allows it; one started for testing always does. */
export function requireControlledAppWindowView(): AppWindowView {
  const view = requireAppWindowView()
  if (!view.status().canAct) {
    throw new Error(
      'AI access only looks at this Squad. Its owner can allow more in Settings › General › AI access › Let AI operate this Squad. Or use the test window.'
    )
  }
  return view
}

export function requireTestAppWindowView(): AppWindowView {
  const view = requireAppWindowView()
  if (!view.status().testInstance) {
    throw new Error('Only the test window does this.')
  }
  return view
}
