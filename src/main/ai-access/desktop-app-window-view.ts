import { app, ipcMain, type BrowserWindow } from 'electron'
import {
  AI_TEST_INSTANCE_ENV,
  AI_VIEWED_CHANNEL,
  APP_LOCATION_CHANNEL,
  type AiAccessUse,
  type AppErrorEntry,
  type AppLocation,
  type AppNavigationEntry,
  type AppWindowAction,
  type AppWindowActionResult,
  type AppWindowActivity,
  type AppWindowStatus
} from '../../shared/ai-access/ai-access-contract'
import { isRecord } from '../../shared/agent-status/child-work/agent-status-child-work-value-guards'
import type { AppWindowView } from './app-window-view'
import { AppWindowPage } from './app-window-page'

const MAX_ENTRIES = 200
const MAX_SNAPSHOT_CHARS = 60_000
const TEXT_POLL_MS = 150

const delay = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

function readLocation(value: unknown): AppLocation | null {
  if (!isRecord(value) || typeof value.view !== 'string') {
    return null
  }
  const { view, workspaceId, tab } = value
  return {
    view,
    ...(typeof workspaceId === 'string' ? { workspaceId } : {}),
    ...(isRecord(tab)
      ? {
          tab: {
            id: String(tab.id),
            kind: String(tab.kind),
            title: String(tab.title),
            entityId: String(tab.entityId)
          }
        }
      : {})
  }
}

export class DesktopAppWindowView implements AppWindowView {
  private readonly navigation: AppNavigationEntry[] = []
  private readonly errors: AppErrorEntry[] = []
  private location: AppLocation | null = null
  private page: { window: BrowserWindow; page: AppWindowPage } | null = null
  private readonly testInstance = process.env[AI_TEST_INSTANCE_ENV] === '1'

  constructor(
    private readonly deps: {
      getWindow: () => BrowserWindow | null
      isEnabled: () => boolean
      canAct: () => boolean
    }
  ) {
    ipcMain.on(APP_LOCATION_CHANNEL, (event, value: unknown) => {
      const location = readLocation(value)
      if (location && event.sender === this.deps.getWindow()?.webContents) {
        this.location = location
        this.keep(this.navigation, { ...location, at: Date.now() })
      }
    })
  }

  isEnabled(): boolean {
    return this.testInstance || this.deps.isEnabled()
  }

  /** Called for each main window as it opens. */
  watch(window: BrowserWindow): void {
    if (this.testInstance) {
      window.webContents.setBackgroundThrottling(false)
      window.webContents.once('did-finish-load', () => {
        this.pageOf(window)
          .actShown()
          .catch((error) => console.warn('[ai-access] The test window stays hidden:', error))
      })
    }
    window.webContents.on('console-message', (event) => {
      if (event.level === 'error') {
        this.keep(this.errors, { at: Date.now(), message: event.message.slice(0, 2_000) })
      }
    })
    window.webContents.on('render-process-gone', (_event, details) => {
      this.keep(this.errors, { at: Date.now(), message: `The page crashed: ${details.reason}` })
    })
  }

  status(): AppWindowStatus {
    const window = this.deps.getWindow()
    const [width, height] = window?.getContentSize() ?? [0, 0]
    return {
      version: app.getVersion(),
      testInstance: this.testInstance,
      canAct: this.testInstance || this.deps.canAct(),
      window: { open: window !== null, width, height, visible: window?.isVisible() ?? false },
      location: this.location
    }
  }

  async screenshot(region?: Parameters<AppWindowView['screenshot']>[0]) {
    const { window, page } = this.open()
    const shot = await page.screenshot(region)
    this.showUse(window, 'viewed')
    return shot
  }

  async snapshot() {
    const { window, page } = this.open()
    const text = await page.snapshot()
    this.showUse(window, 'viewed')
    return {
      text: text.slice(0, MAX_SNAPSHOT_CHARS),
      truncated: text.length > MAX_SNAPSHOT_CHARS,
      location: this.location
    }
  }

  activity(since = 0): AppWindowActivity {
    return {
      navigation: this.navigation.filter((entry) => entry.at >= since),
      errors: this.errors.filter((entry) => entry.at >= since)
    }
  }

  async waitForText(text: string, gone: boolean, timeoutMs: number): Promise<boolean> {
    const deadline = Date.now() + timeoutMs
    for (;;) {
      if ((await this.open().page.pageText()).includes(text) !== gone) {
        return true
      }
      if (Date.now() >= deadline) {
        return false
      }
      await delay(TEXT_POLL_MS)
    }
  }

  async act(action: AppWindowAction): Promise<AppWindowActionResult> {
    const { window, page } = this.open()
    const startedAt = Date.now()
    if (action.kind === 'resize') {
      if (!this.testInstance) {
        throw new Error('Only the test window changes size.')
      }
      window.setContentSize(action.width, action.height)
    } else {
      this.showUse(window, 'acted')
      if (!this.testInstance) {
        await page.focusForInput()
      }
      await page.act(action)
    }
    await page.settle()
    return { ...this.activity(startedAt), location: this.location }
  }

  private open(): { window: BrowserWindow; page: AppWindowPage } {
    const window = this.deps.getWindow()
    if (!window || window.isDestroyed()) {
      throw new Error('Squad has no window open.')
    }
    // Windows stops drawing a minimized window, so its picture would be missing or old.
    if (window.isMinimized()) {
      throw new Error('The Squad window is minimized. Ask its owner to restore it.')
    }
    return { window, page: this.pageOf(window) }
  }

  private pageOf(window: BrowserWindow): AppWindowPage {
    if (this.page?.window !== window) {
      this.page = { window, page: new AppWindowPage(window.webContents) }
    }
    return this.page.page
  }

  noteActed(): void {
    const window = this.deps.getWindow()
    if (window && !window.isDestroyed()) {
      this.showUse(window, 'acted')
    }
  }

  private showUse(window: BrowserWindow, use: AiAccessUse): void {
    if (!this.testInstance) {
      window.webContents.send(AI_VIEWED_CHANNEL, use)
    }
  }

  private keep<T>(entries: T[], entry: T): void {
    entries.push(entry)
    if (entries.length > MAX_ENTRIES) {
      entries.shift()
    }
  }
}
