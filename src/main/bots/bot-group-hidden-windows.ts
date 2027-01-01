import { lstat, readdir, readFile, realpath, unlink } from 'node:fs/promises'
import { Agent, request } from 'node:http'
import type { Socket } from 'node:net'
import { join, relative } from 'node:path'
import { z } from 'zod'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import { botGroupCopyInUse } from '../../shared/bots/bot-group-code'
import { runKeyedSerializedOperation } from '../../shared/concurrency/keyed-serialized-operations'
import { findEnclosingGitDir } from '../git/source-control/resolve-git-dir'
import type { OrchestrationDb } from '../runtime/orchestration/db/orchestration-db'
import { isHostShuttingDown } from '../startup/quit/host-shutdown-state'
import { hasActiveBotGroupMembers } from './bot-group-cleanup-state'
import type { BotGroupRuntime } from './bot-group-runtime'

const WINDOW_TIMEOUT_MS = 1_500
const IDLE_MS = 60_000
const WindowRegistration = lazyZodSchema(() =>
  z.object({
    port: z.number().int().min(1).max(65_535),
    token: z.string().regex(/^[A-Za-z0-9_-]{24,256}$/)
  })
)
type WindowRegistration = z.infer<typeof WindowRegistration>

function sendWindowCommand(
  registration: WindowRegistration,
  agent: Agent,
  command: 'ping' | 'stop',
  expectedSocket?: Socket
): Promise<{ body: string; socket: Socket } | 'missing' | 'different' | 'retry'> {
  const { port, token } = registration
  return new Promise((resolve) => {
    const req = request(
      {
        hostname: '127.0.0.1',
        port,
        method: 'POST',
        agent,
        signal: AbortSignal.timeout(WINDOW_TIMEOUT_MS),
        headers: { authorization: `Bearer ${token}` }
      },
      (response) => {
        const socket = response.socket
        if (response.statusCode !== 200 || response.headers['x-orca-window-token'] !== token) {
          resolve((response.statusCode ?? 500) >= 500 ? 'retry' : 'different')
          response.destroy()
          return
        }
        let body = ''
        response.setEncoding('utf8')
        response.on('data', (chunk: string) => {
          body += chunk
          if (body.length > 32) {
            resolve('different')
            response.destroy()
          }
        })
        response.once('error', () => resolve('retry'))
        response.once('end', () => resolve({ body, socket }))
      }
    )
    req.once('error', (error) =>
      resolve('code' in error && error.code === 'ECONNREFUSED' ? 'missing' : 'retry')
    )
    req.once('socket', (socket) => {
      if (expectedSocket && socket !== expectedSocket) {
        req.destroy()
        resolve('retry')
      } else {
        req.end(JSON.stringify({ kind: command }))
      }
    })
  })
}

async function closeRegistration(file: string): Promise<void> {
  const stat = await lstat(file).catch(() => null)
  if (!stat?.isFile()) {
    return
  }
  const text = stat.size <= 4_096 ? await readFile(file, 'utf8').catch(() => null) : null
  if (text) {
    let raw: unknown
    try {
      raw = JSON.parse(text)
    } catch {}
    const parsed = WindowRegistration.safeParse(raw)
    if (parsed.success) {
      const agent = new Agent({ keepAlive: true, maxSockets: 1 })
      try {
        const ping = await sendWindowCommand(parsed.data, agent, 'ping')
        if (ping === 'retry') {
          return
        }
        if (typeof ping !== 'string' && ping.body === 'pong') {
          const stopped = await sendWindowCommand(parsed.data, agent, 'stop', ping.socket)
          if (stopped === 'retry' || (typeof stopped !== 'string' && stopped.body !== 'stopped')) {
            return
          }
        }
      } finally {
        agent.destroy()
      }
    }
  }
  const current = await lstat(file).catch(() => null)
  if (current?.ino === stat.ino && current.mtimeMs === stat.mtimeMs && current.size === stat.size) {
    await unlink(file).catch(() => undefined)
  }
}

export async function closeGroupHiddenWindows(worktreePath: string): Promise<void> {
  const metadata = await findEnclosingGitDir(worktreePath)
  if (!metadata || relative(metadata.worktreeRoot, await realpath(worktreePath)) !== '') {
    return
  }
  const gitDir = await realpath(metadata.gitDir)
  const commonDir = await realpath(metadata.commonDir)
  if (relative(gitDir, commonDir) === '') {
    return
  }
  const directory = join(gitDir, 'squad-windows')
  if (!(await lstat(directory).catch(() => null))?.isDirectory()) {
    return
  }
  const entries = await readdir(directory, { withFileTypes: true })
  for (const entry of entries) {
    if (entry.isFile() && entry.name.endsWith('.json')) {
      await closeRegistration(join(directory, entry.name))
    }
  }
}

export class BotGroupHiddenWindows {
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>()
  private closed = false

  constructor(
    private readonly groups: BotGroupRuntime,
    db: OrchestrationDb
  ) {
    db.onClose(() => {
      this.closed = true
      for (const timer of this.timers.values()) {
        clearTimeout(timer)
      }
      this.timers.clear()
    })
  }

  schedule(groupId: string): void {
    this.cancelTimer(groupId)
    if (this.closed || isHostShuttingDown() || !this.path(groupId)) {
      return
    }
    this.timers.set(groupId, setTimeout(() => this.checkIdle(groupId), IDLE_MS).unref())
  }

  stop(groupId: string): void {
    this.schedule(groupId)
    const path = this.path(groupId)
    if (path) {
      void closeGroupHiddenWindows(path).catch((error: unknown) =>
        console.warn('[bot-groups] could not close the room’s hidden windows', error)
      )
    }
  }

  private cancelTimer(groupId: string): void {
    clearTimeout(this.timers.get(groupId))
    this.timers.delete(groupId)
  }

  private path(groupId: string): string | undefined {
    return botGroupCopyInUse(this.groups.code.shown(groupId))?.path
  }

  private checkIdle(groupId: string): void {
    this.timers.delete(groupId)
    if (this.closed || isHostShuttingDown()) {
      return
    }
    void runKeyedSerializedOperation(this.groups.queues, groupId, async () => {
      const path = this.path(groupId)
      const group = path && this.groups.store.listing().find(({ id }) => id === groupId)
      if (!path || !group || this.timers.has(groupId) || this.closed) {
        return
      }
      if (
        this.groups.backgroundChecks.hasGroup(groupId) ||
        (await hasActiveBotGroupMembers(this.groups, group))
      ) {
        this.schedule(groupId)
      } else if (!this.closed && !this.timers.has(groupId)) {
        await closeGroupHiddenWindows(path)
      }
    }).catch((error: unknown) =>
      console.warn('[bot-groups] could not check the room’s hidden windows', error)
    )
  }
}
