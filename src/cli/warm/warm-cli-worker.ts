// A CLI process that loads its modules ahead of time, runs one command for the Windows launcher
// and exits, so no state passes from one command to the next. Forked by warm-cli-pool.ts.
import { randomBytes, timingSafeEqual } from 'node:crypto'
import { existsSync, renameSync, rmSync, watch, writeFileSync } from 'node:fs'
import { createServer, type Socket } from 'node:net'
import { dirname, join } from 'node:path'
import {
  decodeWarmCliHello,
  encodeWarmCliExit,
  encodeWarmCliFrame,
  WARM_CLI_FRAME,
  WARM_CLI_LOADING_SUFFIX,
  WARM_CLI_READY_SUFFIX,
  WarmCliFrameReader,
  type WarmCliHello
} from '../../shared/cli/warm-cli-protocol'
import type * as CliMainModule from '../cli-main'
import { installWarmCliStreams } from './warm-cli-streams'

type CliMain = typeof CliMainModule

const CLI_ENTRY = join(__dirname, '..', 'index.js')
/** Loaded up front; every other command still runs here and loads its own handlers. */
const PRELOADED_COMMANDS = new Set(['bot', 'orchestration', 'squad', 'repo', 'worktree'])
const CLAIM_TO_CONNECT_MS = 5_000

async function preload(): Promise<CliMain> {
  const [cli, { HANDLER_GROUPS }] = await Promise.all([
    import('../cli-main.js'),
    import('../dispatch/handler-group-manifest.js'),
    import('../runtime/client.js')
  ])
  await Promise.all(
    HANDLER_GROUPS.filter((group) => PRELOADED_COMMANDS.has(group.keys[0].split(' ')[0])).map(
      (group) => group.load()
    )
  )
  return cli
}

function tokensMatch(expected: string, received: string): boolean {
  const [a, b] = [Buffer.from(expected), Buffer.from(received)]
  return a.length === b.length && timingSafeEqual(a, b)
}

function adoptCaller(hello: WarmCliHello): boolean {
  try {
    process.chdir(hello.cwd)
  } catch {
    return false
  }
  for (const name of Object.keys(process.env)) {
    delete process.env[name]
  }
  Object.assign(process.env, hello.env)
  process.argv = [process.execPath, CLI_ENTRY, ...hello.argv]
  return true
}

function runCommand(cli: CliMain, socket: Socket, hello: WarmCliHello): void {
  const streams = installWarmCliStreams(socket, hello)
  let finished = false
  const finish = (code: number): void => {
    if (finished) {
      return
    }
    finished = true
    socket.ref()
    socket.end(encodeWarmCliExit(code), () => process.exit())
  }
  process.on('uncaughtException', (error) => {
    process.stderr.write(`${error?.stack ?? String(error)}\n`)
    finish(1)
  })
  // Like the plain CLI, the command is over once nothing is pending, not when its promise settles.
  process.on('beforeExit', () => finish(Number(process.exitCode ?? 0)))
  socket.on('close', () => {
    if (!finished) {
      process.exit(1)
    }
  })
  socket.write(encodeWarmCliFrame(WARM_CLI_FRAME.accepted))
  streams.release()
  void cli.runCliExecutable(hello.argv, hello.cwd)
}

async function main(basePath: string): Promise<void> {
  const cli = await preload()
  const token = randomBytes(24).toString('hex')
  const pipe = `\\\\.\\pipe\\squad-cli-${process.pid}-${randomBytes(12).toString('hex')}`
  const readyPath = `${basePath}${WARM_CLI_READY_SUFFIX}`

  const server = createServer((socket) => {
    server.close()
    process.send?.('claimed')
    const reader = new WarmCliFrameReader()
    socket.on('error', () => process.exit(1))
    const onData = (chunk: Buffer): void => {
      const [frame] = reader.push(chunk)
      if (!frame) {
        return
      }
      socket.off('data', onData)
      const hello = frame.type === WARM_CLI_FRAME.hello ? decodeWarmCliHello(frame.payload) : null
      if (!hello || !tokensMatch(token, hello.token) || !adoptCaller(hello)) {
        socket.end(encodeWarmCliFrame(WARM_CLI_FRAME.declined), () => process.exit())
        return
      }
      runCommand(cli, socket, hello)
    }
    socket.on('data', onData)
  })
  server.maxConnections = 1
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(pipe, resolve)
  })

  // A launcher claims the file as soon as it appears, so it must appear complete.
  const loadingPath = `${basePath}${WARM_CLI_LOADING_SUFFIX}`
  writeFileSync(loadingPath, [pipe, token, dirname(CLI_ENTRY)].join('\n'), { mode: 0o600 })
  renameSync(loadingPath, readyPath)
  process.send?.('ready')

  // A launcher killed between claiming and connecting would leave this process unreachable.
  const claimWatch = watch(dirname(basePath), { persistent: false }, () => {
    if (!existsSync(readyPath)) {
      claimWatch.close()
      setTimeout(() => {
        if (server.listening) {
          process.exit()
        }
      }, CLAIM_TO_CONNECT_MS).unref()
    }
  })
  claimWatch.on('error', () => claimWatch.close())
  process.on('disconnect', () => {
    if (server.listening) {
      rmSync(readyPath, { force: true })
      process.exit()
    }
  })
  process.channel?.unref()
}

void main(process.argv[2])
