// One window's page over the DevTools protocol: what it shows, and input to it.
import { nativeImage, type WebContents } from 'electron'
import type {
  AppWindowAction,
  AppWindowRegion,
  AppWindowScreenshot
} from '../../shared/ai-access/ai-access-contract'
import { isRecord } from '../../shared/agent-status/child-work/agent-status-child-work-value-guards'
import type { CdpCommandSender } from '../browser/cdp/debugger/cdp-command-sender'
import { acquireElectronDebugger } from '../browser/cdp/debugger/electron-debugger-lease'
import { maskPasswordAxTreeResult } from '../browser/cdp/snapshots/password-ax-mask'
import { buildSnapshot, type RefEntry } from '../browser/cdp/snapshots/snapshot-engine'
import { parseAppWindowKeys, type AppWindowKey } from './app-window-keys'

/** The widest image vision models read without shrinking it themselves. */
const MAX_IMAGE_WIDTH = 1568
const COMMAND_TIMEOUT_MS = 10_000
/** Long enough for an AI to look between two inputs with a menu still open. */
const FOCUS_HELD_MS = 60_000
/** Hover styles are a transition away at most. */
const HOVER_SETTLE_MS = 200
/** The manager's first opening looks for engines for 4 to 6 seconds before its box takes text. */
const ENABLED_WAIT_MS = 15_000
const IS_OFF = `function () { return this.matches(':disabled,[contenteditable="false"]') }`
const delay = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))
/** A spinner or a running reply never stops changing, so this gives up after 1.5 s. */
const SETTLED = `new Promise((resolve) => {
  const done = () => { observer.disconnect(); clearTimeout(quiet); clearTimeout(limit); resolve() }
  const observer = new MutationObserver(() => { clearTimeout(quiet); quiet = setTimeout(done, 300) })
  let quiet = setTimeout(done, 300)
  const limit = setTimeout(done, 1500)
  observer.observe(document, { subtree: true, childList: true, attributes: true, characterData: true })
})`

/** Whether what has the focus takes typing, waiting up to a second for it to. */
const TAKES_TEXT = `new Promise((resolve) => {
  const until = Date.now() + 1000
  const look = () => {
    const at = document.activeElement
    const takes = at && (at.isContentEditable || at.matches('iframe,webview') ||
      (at.matches('input,textarea') && !at.disabled && !at.readOnly))
    return takes ? resolve(true) : Date.now() > until ? resolve(false) : setTimeout(look, 50)
  }
  look()
})`

function withTimeout<T>(work: Promise<T>, method: string): Promise<T> {
  let timer: NodeJS.Timeout
  return Promise.race([
    work,
    new Promise<never>((_resolve, reject) => {
      timer = setTimeout(
        () => reject(new Error(`The window did not answer in time (${method}).`)),
        COMMAND_TIMEOUT_MS
      )
    })
  ]).finally(() => clearTimeout(timer))
}

const inPixels = (region: AppWindowRegion, ratio: number): AppWindowRegion => ({
  x: Math.round(region.x * ratio),
  y: Math.round(region.y * ratio),
  width: Math.round(region.width * ratio),
  height: Math.round(region.height * ratio)
})

export class AppWindowPage {
  private refs: ReadonlyMap<string, RefEntry> = new Map()

  private focus: { release: () => void; timer: NodeJS.Timeout } | null = null

  constructor(private readonly webContents: WebContents) {}

  /** A window behind others stops drawing and drops focus, which closes menus and loses typing. For a
   *  while after the last input its page acts as if in front; the window itself never comes forward. */
  async focusForInput(): Promise<void> {
    if (this.focus) {
      this.focus.timer.refresh()
      return
    }
    const lease = acquireElectronDebugger(this.webContents)
    const timer = setTimeout(() => this.dropFocus(), FOCUS_HELD_MS)
    timer.unref()
    this.focus = { release: () => lease.release(), timer }
    await this.using(drawAndFocus).catch((error: unknown) => {
      this.dropFocus()
      throw error
    })
  }

  private dropFocus(): void {
    const held = this.focus
    this.focus = null
    if (!held) {
      return
    }
    clearTimeout(held.timer)
    void this.using(async (send) => {
      await send('Page.stopScreencast')
      await send('Emulation.setFocusEmulationEnabled', { enabled: false })
    })
      // The page is gone, and its focus with it.
      .catch(() => {})
      .finally(held.release)
  }

  /** For a hidden window: its page draws and takes keys as if shown, for as long as this holds. */
  async actShown(): Promise<void> {
    acquireElectronDebugger(this.webContents)
    await this.using(drawAndFocus)
  }

  private async using<T>(run: (send: CdpCommandSender) => Promise<T>): Promise<T> {
    const lease = acquireElectronDebugger(this.webContents)
    const raw: CdpCommandSender = (method, params) =>
      withTimeout(this.webContents.debugger.sendCommand(method, params), method)
    try {
      return await run(async (method, params) =>
        method === 'Accessibility.getFullAXTree'
          ? maskPasswordAxTreeResult(await raw(method, params), (backendNodeId) =>
              raw('DOM.describeNode', { backendNodeId })
            )
          : raw(method, params)
      )
    } finally {
      lease.release()
    }
  }

  /** `capturePage` is faster but gives a hidden window's old picture; cropping here instead of there
   *  spares the page a layout its user would see. */
  screenshot(region?: AppWindowRegion): Promise<AppWindowScreenshot> {
    return this.using(async (send) => {
      const result = await send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true })
      if (!isRecord(result) || typeof result.data !== 'string') {
        throw new Error('The window could not be captured.')
      }
      const whole = nativeImage.createFromBuffer(Buffer.from(result.data, 'base64'))
      const image = region
        ? whole.crop(inPixels(region, Number(await evaluate(send, 'devicePixelRatio')) || 1))
        : whole
      const { width, height } = image.getSize()
      if (!width || !height) {
        throw new Error('That region is outside the window.')
      }
      const shown = width > MAX_IMAGE_WIDTH ? image.resize({ width: MAX_IMAGE_WIDTH }) : image
      return { data: shown.toPNG().toString('base64'), ...shown.getSize() }
    })
  }

  snapshot(): Promise<string> {
    return this.using(async (send) => {
      const { snapshot, refMap } = await buildSnapshot(send, undefined, undefined, true)
      this.refs = refMap
      return snapshot
    })
  }

  pageText(): Promise<string> {
    return this.using(async (send) => String(await evaluate(send, 'document.body.innerText')))
  }

  /** Waits for what an action opens: until the page has not changed for a moment. */
  settle(): Promise<unknown> {
    return this.using((send) => evaluate(send, SETTLED))
  }

  act(action: Exclude<AppWindowAction, { kind: 'resize' }>): Promise<void> {
    return this.using(async (send) => {
      switch (action.kind) {
        case 'click':
          return this.click(send, action.ref, action.button ?? 'left', action.clicks ?? 1)
        case 'type':
          return this.type(send, action)
        case 'key':
          return pressKey(send, parseAppWindowKeys(action.keys))
        case 'scroll': {
          const { x, y } = action.ref ? await this.pointOf(send, action.ref) : await centerOf(send)
          await send('Input.dispatchMouseEvent', {
            type: 'mouseWheel',
            x,
            y,
            deltaX: action.x ?? 0,
            deltaY: action.y ?? 0
          })
        }
      }
    })
  }

  private nodeOf(ref: string): number {
    const entry = this.refs.get(ref)
    if (!entry) {
      throw new Error(`${ref} is not in the latest snapshot. Take a new one.`)
    }
    return entry.backendDOMNodeId
  }

  /** The middle of the element, refused when something else would take the click. A row's buttons
   *  can take one only while the pointer is over the row, so it goes there first. */
  private async pointOf(send: CdpCommandSender, ref: string): Promise<{ x: number; y: number }> {
    const point = await this.placeOf(send, ref)
    if (point.own) {
      return { x: point.x, y: point.y }
    }
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: point.x, y: point.y })
    await delay(HOVER_SETTLE_MS)
    const hovered = await this.placeOf(send, ref)
    if (!hovered.own) {
      throw new Error(`${ref} is covered by "${hovered.cover}".`)
    }
    return { x: hovered.x, y: hovered.y }
  }

  private async callOn(
    send: CdpCommandSender,
    ref: string,
    functionDeclaration: string
  ): Promise<unknown> {
    const backendNodeId = this.nodeOf(ref)
    const resolved = await send('DOM.resolveNode', { backendNodeId }).catch(() => null)
    const object = isRecord(resolved) && isRecord(resolved.object) ? resolved.object : null
    if (typeof object?.objectId !== 'string') {
      throw new Error(`${ref} is no longer on the page. Take a new snapshot.`)
    }
    const called = await send('Runtime.callFunctionOn', {
      objectId: object.objectId,
      returnByValue: true,
      functionDeclaration
    })
    return isRecord(called) && isRecord(called.result) ? called.result.value : null
  }

  private async placeOf(
    send: CdpCommandSender,
    ref: string
  ): Promise<{ x: number; y: number; own: boolean; cover: string }> {
    const point = await this.callOn(
      send,
      ref,
      `function () {
        this.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'instant' })
        const { left, top, width, height } = this.getBoundingClientRect()
        const x = left + width / 2
        const y = top + height / 2
        const hit = document.elementFromPoint(x, y)
        const own = hit && (this === hit || this.contains(hit) || hit.contains(this))
        const cover = hit?.closest('[role],button,a,[aria-label]') ?? hit
        return {
          x, y, width, height, own: Boolean(own),
          cover: cover ? (cover.getAttribute('aria-label') || cover.innerText || cover.tagName).slice(0, 80) : ''
        }
      }`
    )
    if (!isRecord(point) || typeof point.x !== 'number' || typeof point.y !== 'number') {
      throw new Error(`${ref} has no position.`)
    }
    if (!point.width || !point.height) {
      throw new Error(`${ref} is not shown.`)
    }
    return { x: point.x, y: point.y, own: point.own === true, cover: String(point.cover) }
  }

  private async click(
    send: CdpCommandSender,
    ref: string,
    button: 'left' | 'right',
    clicks: number
  ): Promise<void> {
    const point = await this.pointOf(send, ref)
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', ...point })
    for (let clickCount = 1; clickCount <= clicks; clickCount += 1) {
      for (const type of ['mousePressed', 'mouseReleased']) {
        await send('Input.dispatchMouseEvent', { type, ...point, button, clickCount })
      }
    }
  }

  /** A page just opened keeps its box off while it loads, and a click on it then is lost. */
  private async enabled(send: CdpCommandSender, ref: string): Promise<void> {
    const until = Date.now() + ENABLED_WAIT_MS
    while ((await this.callOn(send, ref, IS_OFF)) === true && Date.now() < until) {
      await delay(50)
    }
  }

  private async type(
    send: CdpCommandSender,
    action: Extract<AppWindowAction, { kind: 'type' }>
  ): Promise<void> {
    if (action.ref) {
      await this.enabled(send, action.ref)
      await this.click(send, action.ref, 'left', 1)
    }
    // A box still loading, or drawn again since, takes no focus: the text would go nowhere.
    if ((await evaluate(send, TAKES_TEXT)) !== true) {
      throw new Error(
        `${action.ref ?? 'What has the focus'} takes no text now. Take a new snapshot and try again.`
      )
    }
    if (action.replace) {
      await evaluate(send, `document.execCommand('selectAll')`)
    }
    await send('Input.insertText', { text: action.text })
    if (action.submit) {
      await pressKey(send, parseAppWindowKeys('Enter'))
    }
  }
}

async function drawAndFocus(send: CdpCommandSender): Promise<void> {
  await send('Emulation.setFocusEmulationEnabled', { enabled: true })
  // Never acknowledged, so it sends a frame or two and then only keeps the page drawn.
  await send('Page.startScreencast', { format: 'jpeg', quality: 1, maxWidth: 16, maxHeight: 16 })
}

async function evaluate(send: CdpCommandSender, expression: string): Promise<unknown> {
  const response = await send('Runtime.evaluate', {
    expression,
    returnByValue: true,
    awaitPromise: true
  })
  return isRecord(response) && isRecord(response.result) ? response.result.value : undefined
}

async function centerOf(send: CdpCommandSender): Promise<{ x: number; y: number }> {
  const size = await evaluate(send, '({ x: innerWidth / 2, y: innerHeight / 2 })')
  return isRecord(size) && typeof size.x === 'number' && typeof size.y === 'number'
    ? { x: size.x, y: size.y }
    : { x: 0, y: 0 }
}

async function pressKey(send: CdpCommandSender, { text, ...key }: AppWindowKey): Promise<void> {
  await send('Input.dispatchKeyEvent', {
    type: text ? 'keyDown' : 'rawKeyDown',
    ...key,
    ...(text ? { text } : {})
  })
  await send('Input.dispatchKeyEvent', { type: 'keyUp', ...key })
}
