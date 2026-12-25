// A hidden Squad with made-up data, started for one AI client and gone with it.
import type { ChildProcess } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { createWriteStream, existsSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { createServer, type Server } from 'node:net'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { spawnProcess } from '@orca/process-host'
import { forceTerminateProcessTree } from '@orca/process-host/process-tree-termination'
import {
  AI_TEST_OWNER_SOCKET_ENV,
  type AppWindowStatus
} from '../../../shared/ai-access/ai-access-contract'
import { RuntimeClient } from '../../runtime/client'
import { RuntimeClientError } from '../../runtime/connection/types'
import type { TestWindowApp } from './test-window-app'
import { createTestWindowProfile, type TestWindowProfileOptions } from './test-window-profile'

const START_TIMEOUT_MS = 90_000
const LOG_TAIL_CHARS = 1_500

export type TestWindowStart = TestWindowApp & {
  profile: string
  bots: { id: string; name: string }[]
  group: { id: string; name: string }
  projects: { id: string; name: string }[]
}

export class TestWindow {
  private constructor(
    readonly client: RuntimeClient,
    private readonly child: ChildProcess,
    /** The app quits when this process, and with it this socket, is gone. */
    private readonly owner: Server,
    private readonly userData: string
  ) {}

  static async start(
    app: TestWindowApp,
    options: TestWindowProfileOptions & { width: number; height: number }
  ): Promise<{ window: TestWindow; started: TestWindowStart }> {
    const profile = createTestWindowProfile(options)
    const logPath = join(profile.userData, 'test-window.log')
    const ownerSocket =
      process.platform === 'win32'
        ? `\\\\.\\pipe\\squad-test-${randomUUID()}`
        : join(profile.userData, 'owner.sock')
    const owner = createServer((socket) => socket.on('error', () => {}).resume())
    await once(owner.listen(ownerSocket), 'listening')
    const child = spawnProcess({
      program: app.program,
      args: app.args,
      cwd: app.cwd ?? profile.userData,
      env: { ...profile.env, [AI_TEST_OWNER_SOCKET_ENV]: ownerSocket },
      stdio: ['ignore', 'pipe', 'pipe']
    })
    const log = createWriteStream(logPath)
    child.stdout?.pipe(log, { end: false })
    child.stderr?.pipe(log, { end: false })
    // No remote selection: this client only ever reaches the Squad it started.
    const client = new RuntimeClient(profile.userData, 30_000, null, null)
    const window = new TestWindow(client, child, owner, profile.userData)
    try {
      await window.waitUntilOpen(logPath)
      await window.call('aiAccess.act', {
        action: { kind: 'resize', width: options.width, height: options.height }
      })
      for (const path of profile.projects) {
        await window.call('repo.add', { path })
      }
      const listed = await window.call<{ projects: { id: string; displayName: string }[] }>(
        'project.list'
      )
      const projects = listed.projects.map(({ id, displayName }) => ({ id, name: displayName }))
      const seed = await window.call<Pick<TestWindowStart, 'bots' | 'group'>>('aiAccess.seed', {
        projectIds: projects.map((project) => project.id)
      })
      await window.call('aiAccess.waitForText', { text: seed.group.name, timeoutMs: 10_000 })
      return { window, started: { ...app, profile: profile.userData, projects, ...seed } }
    } catch (error) {
      await window.stop()
      throw error
    }
  }

  async call<T>(method: string, params: unknown = {}, timeoutMs?: number): Promise<T> {
    if (this.child.exitCode !== null) {
      throw new RuntimeClientError(
        'runtime_unavailable',
        `The test window exited with ${this.child.exitCode}. Start another.`
      )
    }
    const response = await this.client.call<T>(
      method,
      params,
      timeoutMs === undefined ? undefined : { timeoutMs }
    )
    return response.result
  }

  async stop(): Promise<void> {
    // Its terminal host outlives an app by design; this one has no app to come back to.
    const hostPids = this.readTerminalHostPids()
    await forceTerminateProcessTree(this.child)
    this.owner.close()
    for (const pid of hostPids) {
      try {
        process.kill(pid)
      } catch {
        // It ended with the app.
      }
    }
    for (let attempt = 0; attempt < 10; attempt += 1) {
      try {
        rmSync(this.userData, { recursive: true, force: true })
        return
      } catch {
        // Windows frees a stopped process's files a moment later.
        await delay(500)
      }
    }
  }

  private async waitUntilOpen(logPath: string): Promise<void> {
    const deadline = Date.now() + START_TIMEOUT_MS
    for (;;) {
      if (this.child.exitCode !== null || Date.now() >= deadline) {
        const log = existsSync(logPath) ? readFileSync(logPath, 'utf8').slice(-LOG_TAIL_CHARS) : ''
        throw new RuntimeClientError(
          'runtime_unavailable',
          this.child.exitCode === null
            ? `The test window did not open in ${START_TIMEOUT_MS / 1000} s.\n${log}`
            : `The test window exited with ${this.child.exitCode} while starting.\n${log}`
        )
      }
      // The metadata file and the window each appear on their own time.
      const status = existsSync(join(this.userData, 'orca-runtime.json'))
        ? await this.call<AppWindowStatus>('aiAccess.status').catch(() => null)
        : null
      if (status?.window.open && status.location) {
        return
      }
      await delay(300)
    }
  }

  private readTerminalHostPids(): number[] {
    const directory = join(this.userData, 'daemon')
    try {
      return readdirSync(directory)
        .filter((name) => name.endsWith('.pid'))
        .map((name): unknown => JSON.parse(readFileSync(join(directory, name), 'utf8')).pid)
        .filter((pid) => typeof pid === 'number')
    } catch {
      return []
    }
  }
}
