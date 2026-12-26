import { rm, writeFile } from 'node:fs/promises'
import { connect } from 'node:net'
import { join } from 'node:path'
import { app, type BrowserWindow } from 'electron'
import {
  AI_ACCESS_OFF_FILE,
  AI_TEST_OWNER_SOCKET_ENV
} from '../../shared/ai-access/ai-access-contract'
import type { GlobalSettings } from '../../shared/settings/global-settings-types'
import { installAppWindowView } from './app-window-view'
import { DesktopAppWindowView } from './desktop-app-window-view'

type AiAccessSettings = Pick<GlobalSettings, 'aiAccessEnabled' | 'aiAccessControl'>

const isOn = (settings: AiAccessSettings): boolean => settings.aiAccessEnabled !== false

let watchWindow: ((window: BrowserWindow) => void) | null = null

/** Called with each main window as it opens; the first installs AI access for all of them. */
export function watchWindowForAiAccess(window: BrowserWindow, deps: AiAccessDeps): void {
  watchWindow ??= installAiAccess(deps)
  watchWindow(window)
}

type AiAccessDeps = {
  userDataPath: string
  getWindow: () => BrowserWindow | null
  getSettings: () => AiAccessSettings
  onSettingsChanged: (listener: (updates: Partial<GlobalSettings>) => void) => unknown
}

function installAiAccess(deps: AiAccessDeps): (window: BrowserWindow) => void {
  const view = new DesktopAppWindowView({
    getWindow: deps.getWindow,
    isEnabled: () => isOn(deps.getSettings()),
    canAct: () => deps.getSettings().aiAccessControl === true
  })
  installAppWindowView(view)
  const ownerSocket = process.env[AI_TEST_OWNER_SOCKET_ENV]
  if (ownerSocket) {
    // A killed server cannot stop its test window, but its socket closes.
    connect(ownerSocket)
      .on('error', () => {})
      .once('close', () => app.exit())
      .resume()
  }

  const offFile = join(deps.userDataPath, AI_ACCESS_OFF_FILE)
  // Changes write in turn, so the file ends as the last one left the switch.
  let written = Promise.resolve()
  const record = (): void => {
    written = written
      .then(() =>
        isOn(deps.getSettings()) ? rm(offFile, { force: true }) : writeFile(offFile, '')
      )
      .catch((error) => console.warn('[ai-access] Could not record the switch:', error))
  }
  record()
  deps.onSettingsChanged((updates) => {
    if ('aiAccessEnabled' in updates) {
      record()
    }
  })
  return (window) => view.watch(window)
}
