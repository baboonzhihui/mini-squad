import { existsSync, watch, type FSWatcher } from 'node:fs'
import { join } from 'node:path'
import {
  AI_ACCESS_OFF_FILE,
  type AppWindowStatus
} from '../../../shared/ai-access/ai-access-contract'
import type {
  SquadCall,
  SquadWindows,
  TestWindowOptions
} from '../../../main/mcp-servers/squad-server/squad-window-tools'
import { RuntimeClient } from '../../runtime/client'
import { getDefaultUserDataPath } from '../../runtime/profile/metadata'
import { RuntimeClientError } from '../../runtime/connection/types'
import { TestWindow, type TestWindowStart } from './test-window'
import { resolveTestWindowApp } from './test-window-app'

/** The Squad in use and this server's one test window, both closed to it while AI access is off. */
export class SquadMcpWindows implements SquadWindows {
  private readonly userData = getDefaultUserDataPath()
  private readonly offFile = join(this.userData, AI_ACCESS_OFF_FILE)
  private offWatch: FSWatcher | null = null
  private current: TestWindow | null = null
  /** Starts and stops run in turn, so a second start never leaves a first window behind. */
  private change: Promise<unknown> = Promise.resolve()

  constructor(
    private readonly cwd: string,
    readonly fromSquadBot: boolean
  ) {}

  async live(): Promise<SquadCall> {
    this.assertOn()
    const client = new RuntimeClient(this.userData, 30_000, null, null)
    return async <T>(method: string, params: unknown = {}, timeoutMs?: number) => {
      try {
        const options = timeoutMs === undefined ? undefined : { timeoutMs }
        return (await client.call<T>(method, params, options)).result
      } catch (error) {
        if (error instanceof RuntimeClientError && error.code === 'method_not_found') {
          throw new RuntimeClientError(
            'method_not_found',
            'The running Squad is too old to be looked at. Ask its owner to update and restart it.'
          )
        }
        throw error
      }
    }
  }

  async control(): Promise<SquadCall> {
    const call = await this.live()
    // The host refuses input itself; this covers the calls any local command may make.
    if ((await call<AppWindowStatus>('aiAccess.status')).canAct !== true) {
      throw new RuntimeClientError(
        'forbidden',
        'AI access only looks at this Squad. Its owner can allow more in Settings › General › AI access › Let AI operate this Squad (Squad 0.1.14 or later). Or use the test window.'
      )
    }
    return call
  }

  async test(): Promise<SquadCall> {
    this.assertOn()
    const window = this.current
    if (!window) {
      throw new RuntimeClientError('invalid_argument', 'No test window is open. Call test_start.')
    }
    return (method, params, timeoutMs) => window.call(method, params, timeoutMs)
  }

  startTest(options: TestWindowOptions): Promise<TestWindowStart> {
    return this.inTurn(async () => {
      this.assertOn()
      await this.closeCurrent()
      const { window, started } = await TestWindow.start(
        resolveTestWindowApp({ ...options, cwd: this.cwd }),
        {
          language: options.language ?? 'zh',
          theme: options.theme ?? 'light',
          realAgents: options.real_agents === true,
          width: options.width ?? 1440,
          height: options.height ?? 900
        }
      )
      this.current = window
      this.closeWhenTurnedOff()
      return started
    })
  }

  stopTest(): Promise<void> {
    return this.inTurn(() => this.closeCurrent())
  }

  private inTurn<T>(run: () => Promise<T>): Promise<T> {
    const result = this.change.then(run, run)
    this.change = result.catch(() => {})
    return result
  }

  private async closeCurrent(): Promise<void> {
    this.offWatch?.close()
    this.offWatch = null
    const window = this.current
    this.current = null
    await window?.stop()
  }

  private closeWhenTurnedOff(): void {
    try {
      this.offWatch = watch(this.userData, { persistent: false }, (_event, name) => {
        if (name === AI_ACCESS_OFF_FILE && existsSync(this.offFile)) {
          void this.stopTest()
        }
      })
      this.offWatch.on('error', () => this.offWatch?.close())
    } catch {
      // No profile yet, so nobody has turned it off; every call still checks.
    }
  }

  private assertOn(): void {
    if (existsSync(this.offFile)) {
      throw new RuntimeClientError(
        'forbidden',
        'AI access is off. Its owner can turn it on in Squad: Settings › General › AI access.'
      )
    }
  }
}
