#!/usr/bin/env node
// Starts an installed Squad hidden, with a disposable profile, and runs its bundled CLI against it:
// once in the CLI's own process, then in one the app has preloaded.
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import process from 'node:process'
import { setTimeout as delay } from 'node:timers/promises'

const START_TIMEOUT_MS = 90_000
const WARM_TIMEOUT_MS = 30_000

const appDirArg = process.argv.find((argument) => argument.startsWith('--app-dir='))
assert(appDirArg, 'Usage: smoke-installed-windows-cli.mjs --app-dir=<installed app>')
const appDir = resolve(appDirArg.slice('--app-dir='.length))
const profile = mkdtempSync(join(realpathSync.native(tmpdir()), 'squad-installed-cli-'))
const home = join(profile, 'home')
for (const directory of ['Roaming', 'Local']) {
  mkdirSync(join(home, 'AppData', directory), { recursive: true })
}

const inherited = Object.fromEntries(
  Object.entries(process.env).filter(
    ([name]) => !/^(?:ORCA_|ELECTRON_|HOMEDRIVE|HOMEPATH)/i.test(name)
  )
)
const appEnv = {
  ...inherited,
  HOME: home,
  USERPROFILE: home,
  APPDATA: join(home, 'AppData', 'Roaming'),
  LOCALAPPDATA: join(home, 'AppData', 'Local'),
  ORCA_BACKGROUND_LAUNCH: '1',
  ORCA_E2E_HEADLESS: '1',
  ORCA_E2E_HOME_DIR: home,
  ORCA_E2E_USER_DATA_DIR: profile
}

async function waitFor(what, timeoutMs, isReady) {
  const deadline = Date.now() + timeoutMs
  while (!isReady()) {
    assert(Date.now() < deadline, `Timed out waiting for ${what}`)
    await delay(200)
  }
}

function runCli(args, env = {}) {
  const startedAt = performance.now()
  const result = spawnSync(join(appDir, 'resources', 'bin', 'orca.exe'), args, {
    encoding: 'utf8',
    env: { ...inherited, ORCA_USER_DATA_PATH: profile, ...env },
    timeout: 60_000,
    windowsHide: true
  })
  const label = `orca ${args.join(' ')}`
  assert.equal(
    result.status,
    0,
    `${label} failed: ${result.error ?? result.stderr}${result.stdout}`
  )
  console.log(
    `[installed-cli-smoke] ${label} passed in ${Math.round(performance.now() - startedAt)} ms`
  )
  return JSON.parse(result.stdout)
}

const app = spawn(join(appDir, 'mini-squad.exe'), [], { env: appEnv, stdio: 'inherit' })
try {
  await waitFor('the app to serve its runtime', START_TIMEOUT_MS, () => {
    assert.equal(app.exitCode, null, `Squad exited with ${app.exitCode}`)
    return existsSync(join(profile, 'orca-runtime.json'))
  })
  const plain = runCli(['repo', 'list', '--json'], { ORCA_WARM_CLI: '0' })
  const warmDirectory = join(profile, 'cli-warm')
  const listWarm = () => (existsSync(warmDirectory) ? readdirSync(warmDirectory) : [])
  // All of them: a command may take one that became ready after a partial list was read.
  await waitFor('every preloaded CLI process', WARM_TIMEOUT_MS, () => {
    const names = listWarm()
    return names.length > 0 && names.every((name) => name.endsWith('.ready'))
  })
  const ready = listWarm()
  const warm = runCli(['repo', 'list', '--json'])
  assert.deepEqual(warm.result, plain.result)
  assert(
    ready.some((name) => !existsSync(join(warmDirectory, name))),
    `The launcher did not use a preloaded CLI process. Before: ${ready}. After: ${listWarm()}`
  )
} finally {
  if (app.pid && app.exitCode === null) {
    spawnSync('taskkill', ['/pid', String(app.pid), '/t', '/f'], { windowsHide: true })
  }
  rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 })
}
