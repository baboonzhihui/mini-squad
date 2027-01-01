#!/usr/bin/env node
// The built app in a hidden window, on a profile and home of its own, with bots and a group to look at.
// Usage: pnpm app:hidden start [--real-agents] | run <file.js|-> | shot <name> | stop
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'
import { withHeavyCommandSlot } from '../../preflight/heavy-commands/heavy-command-slot.mjs'

const projectRoot = path.resolve(import.meta.dirname, '../../../..')
const workDir = path.join(projectRoot, '.cache', 'hidden-app')
const statePath = path.join(workDir, 'server.json')
const builtPath = path.join(projectRoot, '.cache', 'hidden-app-built.json')
const START_TIMEOUT_MS = 90_000
export const HIDDEN_APP_BUILD_LABEL = 'pnpm app:hidden build'
// Measured on Windows: combined tree peaked at 4270 MiB WS / 4694 MiB private (27.5s);
// electron-vite alone peaked at 4369 MiB WS / 4742 MiB private; free memory dropped 5133 MiB.
export const BUILD_RESERVE_MIB = 5200
export const BUILD_RAMP_MS = 28_000

export function chooseHiddenAppBuildSlot({ availableMiB, maxAdmissibleMiB, activeSlots }) {
  // Never run two hidden-app builds at once across worktrees, even when free memory is plentiful.
  if (activeSlots.some((slot) => slot.label === HIDDEN_APP_BUILD_LABEL)) {
    return {
      admit: false,
      needMiB: BUILD_RESERVE_MIB,
      reserveMiB: BUILD_RESERVE_MIB,
      rampMs: BUILD_RAMP_MS
    }
  }
  if (activeSlots.length === 0 && BUILD_RESERVE_MIB > maxAdmissibleMiB) {
    return {
      admit: true,
      needMiB: BUILD_RESERVE_MIB,
      reserveMiB: BUILD_RESERVE_MIB,
      rampMs: BUILD_RAMP_MS
    }
  }
  const effectiveNeedMiB = Math.min(BUILD_RESERVE_MIB, Math.max(1, maxAdmissibleMiB))
  return {
    admit: availableMiB >= effectiveNeedMiB,
    needMiB: effectiveNeedMiB,
    reserveMiB: BUILD_RESERVE_MIB,
    rampMs: BUILD_RAMP_MS
  }
}

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { 'real-agents': { type: 'boolean', default: false } }
})
const [command, argument] = positionals

function readState() {
  try {
    return JSON.parse(readFileSync(statePath, 'utf8'))
  } catch {
    return null
  }
}

async function ask(state, body) {
  const response = await fetch(`http://127.0.0.1:${state.port}/`, {
    method: 'POST',
    headers: { authorization: `Bearer ${state.token}` },
    body: JSON.stringify(body)
  })
  const text = await response.text()
  if (!response.ok) {
    throw new Error(text)
  }
  return text
}

async function running() {
  const state = readState()
  return state && (await ask(state, { kind: 'ping' }).catch(() => null)) === 'pong' ? state : null
}

function newestSource(directory) {
  let newest = 0
  for (const entry of readdirSync(directory, { withFileTypes: true, recursive: true })) {
    if (entry.isFile() && !/\.(?:test|fixture)\.tsx?$/.test(entry.name)) {
      newest = Math.max(newest, statSync(path.join(entry.parentPath, entry.name)).mtimeMs)
    }
  }
  return newest
}

async function build(script, extraEnv = {}) {
  const child = spawn(process.execPath, script, {
    cwd: projectRoot,
    stdio: ['ignore', 'ignore', 'inherit'],
    windowsHide: true,
    env: { ...process.env, ...extraEnv, ORCA_BACKGROUND_LAUNCH: '1', VITE_EXPOSE_STORE: 'true' }
  })
  const [code] = await once(child, 'exit')
  if (code !== 0) {
    throw new Error(`${script[0]} failed`)
  }
}

function isBuildStale() {
  const output = path.join(projectRoot, 'out', 'main', 'index.js')
  const builtAt = existsSync(output) ? statSync(output).mtimeMs : 0
  const ours = existsSync(builtPath) ? JSON.parse(readFileSync(builtPath, 'utf8')).mtimeMs : -1
  return builtAt !== ours || newestSource(path.join(projectRoot, 'src')) >= builtAt
}

/** Only a build of this mode has the store on the page, so any other build in `out` is replaced. */
async function buildIfStale() {
  if (!isBuildStale()) {
    return
  }
  await withHeavyCommandSlot(
    {
      root: projectRoot,
      label: HIDDEN_APP_BUILD_LABEL,
      chooseNeed: chooseHiddenAppBuildSlot
    },
    async (slot) => {
      if (!isBuildStale()) {
        return
      }
      const output = path.join(projectRoot, 'out', 'main', 'index.js')
      console.log('[hidden-app] building the app (about a minute)…')
      mkdirSync(path.dirname(builtPath), { recursive: true })
      const results = await Promise.allSettled([
        build(['config/scripts/cli-build/build-cli.mjs'], slot.env),
        build(
          ['config/scripts/desktop-build/execution/run-electron-vite-build.mjs', '--mode', 'e2e'],
          slot.env
        )
      ])
      const failure = results.find((result) => result.status === 'rejected')
      if (failure) {
        throw failure.reason
      }
      writeFileSync(builtPath, JSON.stringify({ mtimeMs: statSync(output).mtimeMs }))
    }
  )
}

const HELP = `The app is running hidden, on its own data. Nothing here touches the owner's Squad.
  pnpm app:hidden shot <name>      saves .cache/hidden-app/shots/<name>.png and prints its path
  pnpm app:hidden run <file.js|->  runs the body of an async function with:
      page   Playwright page          rpc(method, params)  a host call, e.g. rpc('bots.list', {})
      shot(name)  a screenshot        size(width, height)  the viewport
      settings(name)  opens Settings, at a page of its sidebar when named, e.g. settings('外观')
      bots, group  the three bots and the group already made; repo  a small git project
  pnpm app:hidden stop
Bots answer from a stand-in for Claude: "slow" in a message keeps its bot working for a minute, and each
line "run: <command>" runs in the bot's own shell, such as "run: orca bot item list"; a line
"say: <words>" is its reply.`

/** Outlives the shell that asked. On Windows an agent's shell tool puts what it starts in a job: it waits
 *  for all of it, or ends all of it, `detached` or not. Windows itself starts the server outside one. */
function startServer(command) {
  if (process.platform === 'win32') {
    const line = command.map((part) => `"${part}"`).join(' ')
    const script = `$p = New-CimInstance Win32_ProcessStartup -ClientOnly -Property @{ ShowWindow = [uint16]0 }
$r = Invoke-CimMethod Win32_Process Create -Arguments @{ CommandLine = $env:HIDDEN_APP_COMMAND; CurrentDirectory = $env:HIDDEN_APP_FOLDER; ProcessStartupInformation = $p }
exit $r.ReturnValue`
    try {
      execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], {
        env: { ...process.env, HIDDEN_APP_COMMAND: line, HIDDEN_APP_FOLDER: projectRoot },
        stdio: 'ignore',
        windowsHide: true
      })
      return
    } catch {
      console.warn(
        '[hidden-app] Windows refused to start it on its own; it may end with this shell.'
      )
    }
  }
  const [program, ...args] = command
  const server = spawn(program, args, {
    cwd: projectRoot,
    detached: true,
    stdio: 'ignore',
    windowsHide: true
  })
  server.unref()
}

async function start() {
  if (await running()) {
    console.log(`Already running.\n${HELP}`)
    return
  }
  await buildIfStale()
  rmSync(workDir, { recursive: true, force: true })
  mkdirSync(path.join(workDir, 'shots'), { recursive: true })
  startServer([
    process.execPath,
    fileURLToPath(new URL('./hidden-app-server.mjs', import.meta.url)),
    ...(values['real-agents'] ? ['--real-agents'] : [])
  ])
  const deadline = Date.now() + START_TIMEOUT_MS
  while (Date.now() < deadline) {
    const failure = path.join(workDir, 'failed.txt')
    if (existsSync(failure)) {
      throw new Error(readFileSync(failure, 'utf8'))
    }
    if (await running()) {
      console.log(HELP)
      return
    }
    await delay(300)
  }
  throw new Error(`The app did not start in time; see ${path.join(workDir, 'app.log')}`)
}

async function requireRunning() {
  const state = await running()
  if (!state) {
    throw new Error('Not running. Start it with: pnpm app:hidden start')
  }
  return state
}

async function main() {
  switch (command) {
    case 'start':
      return start()
    case 'run': {
      const script = readFileSync(argument === '-' ? 0 : path.resolve(argument ?? ''), 'utf8')
      console.log(await ask(await requireRunning(), { kind: 'run', script }))
      return
    }
    case 'shot':
      console.log(await ask(await requireRunning(), { kind: 'shot', name: argument ?? 'shot' }))
      return
    case 'stop': {
      const state = await running()
      if (state) {
        await ask(state, { kind: 'stop' })
      }
      console.log(state ? 'Stopped.' : 'Not running.')
      return
    }
    default:
      console.error(
        'Usage: pnpm app:hidden start [--real-agents] | run <file.js|-> | shot <name> | stop'
      )
      process.exitCode = 2
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error)
    process.exitCode = 1
  })
}
