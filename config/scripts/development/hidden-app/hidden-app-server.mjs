// Holds the hidden app for `pnpm app:hidden`: launches it, fills it, and runs what the command sends.
// It runs code on request, so it answers only on this computer and only to the token beside its port.
import { execFileSync, spawn } from 'node:child_process'
import { once } from 'node:events'
import { finished } from 'node:stream/promises'
import { randomBytes, timingSafeEqual } from 'node:crypto'
import {
  createWriteStream,
  existsSync,
  mkdirSync,
  realpathSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { createServer } from 'node:http'
import { createRequire } from 'node:module'
import path from 'node:path'
import process from 'node:process'
import { setTimeout as delay } from 'node:timers/promises'

const projectRoot = path.resolve(import.meta.dirname, '../../../..')
const workDir = path.join(projectRoot, '.cache', 'hidden-app')
const profile = path.join(workDir, 'profile')
const home = path.join(profile, 'home')
const repo = path.join(workDir, 'demo-shop')
const bin = path.join(workDir, 'bin')
const IDLE_MS = 30 * 60_000
const realAgents = process.argv.includes('--real-agents')
const require = createRequire(import.meta.url)
const AsyncFunction = (async () => {}).constructor
const token = randomBytes(24).toString('hex')

/** No account, key or setting of the owner's reaches the app. */
function appEnvironment() {
  const kept = Object.entries(process.env).filter(
    ([name]) =>
      !/^(?:ORCA_|ELECTRON_|ANTHROPIC|OPENAI|CLAUDE|CODEX|GEMINI|GOOGLE|OPENCODE|CURSOR|AWS_|GH_|GITHUB_|XDG_|HOMEDRIVE|HOMEPATH)|TOKEN|SECRET|API_KEY/i.test(
        name
      )
  )
  const environment = Object.fromEntries(kept)
  const pathName = Object.keys(environment).find((name) => name.toLowerCase() === 'path') ?? 'PATH'
  return {
    ...environment,
    [pathName]: [bin, environment[pathName] ?? ''].join(path.delimiter),
    HOME: home,
    USERPROFILE: home,
    APPDATA: path.join(home, 'AppData', 'Roaming'),
    LOCALAPPDATA: path.join(home, 'AppData', 'Local'),
    ORCA_BACKGROUND_LAUNCH: '1',
    ORCA_E2E_HEADLESS: '1',
    ORCA_E2E_HOME_DIR: home,
    ORCA_E2E_USER_DATA_DIR: profile
  }
}

/** A command that runs a script of this checkout. */
function writeCommand(directory, name, ...args) {
  const windows = process.platform === 'win32'
  mkdirSync(directory, { recursive: true })
  const file = path.join(directory, windows ? `${name}.cmd` : name)
  const line = [process.execPath, ...args].map((part) => `"${part}"`).join(' ')
  writeFileSync(file, windows ? `@${line} %*\r\n` : `#!/bin/sh\nexec ${line} "$@"\n`, {
    mode: 0o755
  })
  return file
}

/** The end-to-end tests' stand-in for Claude, so no account or quota is used. */
const writeFakeClaude = () =>
  writeCommand(
    bin,
    'claude',
    path.join(projectRoot, 'tests', 'e2e', 'fixtures', 'structured-claude-stub.cjs'),
    path.join(workDir, 'fake-claude.log')
  )

function prepare() {
  for (const directory of ['Roaming', 'Local']) {
    mkdirSync(path.join(home, 'AppData', directory), { recursive: true })
  }
  const cli = path.join(projectRoot, 'out', 'cli', 'index.js')
  writeCommand(bin, 'orca', cli)
  // Where a development app looks for its own command, which gives bots their `squad` tools.
  writeCommand(path.join(profile, 'cli', 'bin'), 'orca-dev', cli)
  writeFileSync(
    path.join(profile, 'orca-data.json'),
    JSON.stringify({
      settings: {
        telemetry: {
          optedIn: false,
          installId: '00000000-0000-4000-8000-000000000000',
          existedBeforeTelemetryRelease: false
        },
        uiLanguage: 'zh',
        defaultTuiAgent: 'claude',
        ...(realAgents ? {} : { agentCmdOverrides: { claude: writeFakeClaude() } })
      },
      onboarding: { flowVersion: 4, closedAt: 1, outcome: 'completed', lastCompletedStep: 5 },
      ui: { contextualToursAutoEligible: false, browserImportHintHidden: true }
    })
  )
  mkdirSync(path.join(repo, 'src'), { recursive: true })
  writeFileSync(path.join(repo, 'README.md'), '# demo-shop\n')
  const git = (...args) => execFileSync('git', args, { cwd: repo, windowsHide: true })
  git('init', '-qb', 'main')
  git('add', '.')
  git('-c', 'user.name=test', '-c', 'user.email=test@example.com', 'commit', '-qm', 'init')
}

async function until(what, attempts, read) {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const value = await read()
    if (value) {
      return value
    }
    await delay(500)
  }
  throw new Error(`Timed out waiting for ${what}`)
}

async function connect(debugPort) {
  const { chromium } = require('@stablyai/playwright-test')
  const browser = await until('the app', 120, () =>
    chromium.connectOverCDP(`http://127.0.0.1:${debugPort}`).catch(() => null)
  )
  return until('its window', 60, async () => {
    for (const page of browser.contexts().flatMap((context) => context.pages())) {
      if (await page.evaluate(() => Boolean(window.api?.runtime)).catch(() => false)) {
        return page
      }
    }
    return null
  })
}

async function seed(rpc) {
  await rpc('repo.add', { path: repo, kind: 'git' })
  const { projects } = await rpc('project.list', {})
  const bots = []
  for (const [name, purpose] of [
    ['技术经理', '定方案、拆任务'],
    ['前端', '界面和交互'],
    ['测试', '验收']
  ]) {
    const made = await rpc('bots.create', {
      name,
      agent: 'claude',
      skipKickoff: true,
      seed: { purpose }
    })
    bots.push(made.bot)
  }
  const { group } = await rpc('bots.groups.create', {
    name: '示例群',
    botIds: bots.map((bot) => bot.id),
    projectId: projects[0].id
  })
  return { bots, group }
}

const freePort = () =>
  new Promise((resolve, reject) => {
    const probe = createServer()
    probe.on('error', reject)
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address()
      probe.close(() => resolve(port))
    })
  })

async function main() {
  prepare()
  const debugPort = await freePort()
  const app = spawn(require('electron'), [projectRoot, `--remote-debugging-port=${debugPort}`], {
    env: appEnvironment(),
    cwd: realpathSync.native(profile),
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true
  })
  const log = createWriteStream(path.join(workDir, 'app.log'))
  app.stdout.pipe(log)
  app.stderr.pipe(log)
  let registration
  const unregister = () => {
    if (registration) {
      rmSync(registration, { force: true })
    }
  }
  const appRunning = () => app.pid && app.exitCode === null && app.signalCode === null
  const stopApp = () => {
    if (!appRunning()) {
      return
    }
    if (process.platform === 'win32') {
      execFileSync('taskkill.exe', ['/PID', String(app.pid), '/T', '/F'], {
        windowsHide: true,
        stdio: 'ignore'
      })
    } else {
      app.kill('SIGTERM')
    }
  }
  let quitting
  const appClosed = once(app, 'close')
  process.once('exit', () => {
    try {
      stopApp()
    } finally {
      unregister()
    }
  })
  app.once('exit', () => {
    if (!quitting) {
      process.exit(0)
    }
  })
  const page = await connect(debugPort)
  page.setDefaultTimeout(10_000)
  const cdp = await page.context().newCDPSession(page)
  const size = (width, height) =>
    cdp.send('Emulation.setDeviceMetricsOverride', {
      width,
      height,
      deviceScaleFactor: 1,
      mobile: false
    })
  await size(1500, 950)
  const stop = async () => {
    const force =
      process.platform === 'win32'
        ? undefined
        : setTimeout(() => {
            if (appRunning()) {
              app.kill('SIGKILL')
            }
          }, 5_000).unref()
    try {
      try {
        stopApp()
      } catch (error) {
        // Taskkill can return an error if a child exited while it walked the tree.
        const closed = await Promise.race([
          appClosed.then(() => true),
          delay(1_000).then(() => false)
        ])
        if (!closed) {
          throw error
        }
      }
      await appClosed
      await finished(log)
      unregister()
      rmSync(path.join(workDir, 'server.json'), { force: true })
    } finally {
      clearTimeout(force)
    }
  }
  const quit = () =>
    (quitting ??= stop().catch((error) => {
      quitting = undefined
      throw error
    }))
  const idleQuit = () =>
    void quit().then(
      () => process.exit(0),
      () => process.exit(1)
    )
  process.once('SIGTERM', idleQuit)
  process.once('SIGINT', idleQuit)
  const rpc = async (method, params) => {
    const answer = await page.evaluate((call) => window.api.runtime.call(call), { method, params })
    if (!answer.ok) {
      throw new Error(`${method}: ${answer.error.message}`)
    }
    return answer.result
  }
  const shot = async (name) => {
    const file = path.join(workDir, 'shots', `${path.basename(name)}.png`)
    await page.screenshot({ path: file })
    return file
  }
  const settings = async (name) => {
    await page.evaluate(() => window.__store.getState().openSettingsPage())
    await page.getByRole('button', { name: '返回应用' }).waitFor()
    if (name) {
      await page.getByRole('button', { name, exact: true }).first().click()
    }
    await delay(500)
  }
  const { bots, group } = await seed(rpc)

  let idle = setTimeout(idleQuit, IDLE_MS)
  const handle = async ({ kind, name, script }) => {
    if (kind === 'ping') {
      return 'pong'
    }
    if (kind === 'shot') {
      return shot(name)
    }
    if (kind === 'stop') {
      await quit()
      setTimeout(() => process.exit(0), 100).unref()
      return 'stopped'
    }
    const given = { page, rpc, shot, size, settings, bots, group, repo }
    const run = new AsyncFunction(...Object.keys(given), script)
    const result = await run(...Object.values(given))
    return typeof result === 'string' ? result : (JSON.stringify(result, null, 2) ?? '')
  }
  const expected = Buffer.from(`Bearer ${token}`)
  const server = createServer((request, response) => {
    const given = Buffer.from(request.headers.authorization ?? '')
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
      response.writeHead(403).end()
      return
    }
    response.setHeader('x-orca-window-token', token)
    clearTimeout(idle)
    idle = setTimeout(idleQuit, IDLE_MS)
    const parts = []
    request.on('data', (part) => parts.push(part))
    request.on('end', () => {
      Promise.resolve()
        .then(() => handle(JSON.parse(Buffer.concat(parts).toString('utf8'))))
        .then(
          (text) => response.end(text),
          (error) => response.writeHead(500).end(String(error?.stack ?? error).slice(0, 2000))
        )
    })
  })
  server.listen(0, '127.0.0.1', () => {
    const gitDir = execFileSync('git', ['rev-parse', '--absolute-git-dir'], {
      cwd: projectRoot,
      encoding: 'utf8',
      windowsHide: true
    }).trim()
    const directory = path.join(gitDir, 'squad-windows')
    mkdirSync(directory, { recursive: true, mode: 0o700 })
    registration = path.join(directory, `hidden-app-${randomBytes(8).toString('hex')}.json`)
    const state = JSON.stringify({ port: server.address().port, token })
    writeFileSync(registration, state, { mode: 0o600, flag: 'wx' })
    writeFileSync(path.join(workDir, 'server.json'), state, { mode: 0o600 })
  })
}

main().catch((error) => {
  if (existsSync(workDir)) {
    writeFileSync(path.join(workDir, 'failed.txt'), String(error?.stack ?? error))
  }
  process.exit(1)
})
