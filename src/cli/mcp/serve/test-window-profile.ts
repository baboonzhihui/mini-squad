// A test window's own profile, home and demo projects, so it never reads or writes real ones.
import {
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { runProcessSync } from '@orca/process-host'
import {
  AI_TEST_CHAT_PATH_ENV,
  AI_TEST_INSTANCE_ENV
} from '../../../shared/ai-access/ai-access-contract'
import { ONBOARDING_FLOW_VERSION } from '../../../shared/onboarding/onboarding-defaults'
import { pathWithOnlyAgentsIn } from './path-without-agents'

const PROFILE_PREFIX = 'squad-test-'
const OWNER_FILE = 'owner.pid'
/** Agent sign-ins, this session's identity, and what would point the app back at the real one. */
const DROPPED_ENV =
  /^(?:ORCA_|ELECTRON_|ANTHROPIC|OPENAI|CLAUDE|CODEX|GEMINI|GOOGLE|OPENCODE|CURSOR|AWS_|GH_|GITHUB_|XDG_|HOMEDRIVE|HOMEPATH)|TOKEN|SECRET|API_KEY/i

export type TestWindowProfile = {
  userData: string
  projects: string[]
  env: Record<string, string>
}

export type TestWindowProfileOptions = {
  language: string
  theme: 'light' | 'dark'
  /** Lets bots find the agent CLIs and really answer; off, nothing here costs usage. */
  realAgents: boolean
}

function createDemoProject(parent: string, name: string, files: Record<string, string>): string {
  const root = join(parent, name)
  mkdirSync(join(root, 'src'), { recursive: true })
  for (const [path, text] of Object.entries(files)) {
    writeFileSync(join(root, path), text)
  }
  for (const args of [
    ['init', '-q', '-b', 'main'],
    ['add', '.'],
    ['-c', 'user.name=Squad Test', '-c', 'user.email=test@example.com', 'commit', '-qm', 'init']
  ]) {
    runProcessSync({ program: 'git', args, cwd: root, timeoutMs: 20_000 })
  }
  return root
}

/** Puts the scripted agent where the app looks for `opencode`; returns its folder. */
function installScriptedAgent(directory: string, language: string): string {
  const script = join(__dirname, 'scripted-agent.js')
  mkdirSync(directory)
  if (process.platform === 'win32') {
    writeFileSync(
      join(directory, 'opencode.cmd'),
      `@echo off\r\nset ELECTRON_RUN_AS_NODE=1\r\nset LANG=${language}\r\n"${process.execPath}" "${script}" %*\r\n`
    )
  } else {
    writeFileSync(
      join(directory, 'opencode'),
      `#!/bin/sh\nELECTRON_RUN_AS_NODE=1 LANG=${language} exec "${process.execPath}" "${script}" "$@"\n`,
      { mode: 0o755 }
    )
  }
  return directory
}

/** An AI app that ends abruptly leaves its server no time to delete the profile. */
function removeAbandonedProfiles(parent: string): void {
  for (const name of readdirSync(parent).filter((entry) => entry.startsWith(PROFILE_PREFIX))) {
    const directory = join(parent, name)
    try {
      const owner = Number(readFileSync(join(directory, OWNER_FILE), 'utf8'))
      if (owner > 0 && !isRunning(owner)) {
        rmSync(directory, { recursive: true, force: true })
      }
    } catch {
      // Not one of ours, or still being let go; the next start tries again.
    }
  }
}

function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return !(error instanceof Error && 'code' in error && error.code === 'ESRCH')
  }
}

export function createTestWindowProfile(options: TestWindowProfileOptions): TestWindowProfile {
  // The app compares its home with the system's own spelling of the path.
  const parent = realpathSync.native(tmpdir())
  removeAbandonedProfiles(parent)
  const userData = mkdtempSync(join(parent, PROFILE_PREFIX))
  writeFileSync(join(userData, OWNER_FILE), String(process.pid))
  const home = join(userData, 'home')
  const appData = join(home, 'AppData', 'Roaming')
  const localAppData = join(home, 'AppData', 'Local')
  mkdirSync(appData, { recursive: true })
  mkdirSync(localAppData, { recursive: true })
  writeFileSync(
    join(userData, 'orca-data.json'),
    JSON.stringify({
      settings: {
        uiLanguage: options.language,
        theme: options.theme,
        defaultTuiAgent: 'opencode',
        telemetry: { optedIn: false, installId: '', existedBeforeTelemetryRelease: false }
      },
      onboarding: {
        flowVersion: ONBOARDING_FLOW_VERSION,
        closedAt: 1,
        outcome: 'completed',
        lastCompletedStep: 5
      },
      ui: { contextualToursAutoEligible: false }
    })
  )
  const projects = join(userData, 'projects')
  const env = Object.fromEntries(
    Object.entries(process.env).filter(
      (entry): entry is [string, string] => entry[1] !== undefined && !DROPPED_ENV.test(entry[0])
    )
  )
  return {
    userData,
    projects: [
      createDemoProject(projects, 'demo-shop', {
        'README.md': '# demo-shop\n\nA tiny shop.\n',
        'src/price.js':
          'exports.total = (items) => items.reduce((sum, item) => sum + item.price, 0)\n'
      }),
      createDemoProject(projects, 'demo-docs', {
        'README.md': '# demo-docs\n',
        'src/index.md': '# Welcome\n'
      })
    ],
    env: {
      ...env,
      HOME: home,
      USERPROFILE: home,
      APPDATA: appData,
      LOCALAPPDATA: localAppData,
      ORCA_BACKGROUND_LAUNCH: '1',
      ORCA_E2E_HEADLESS: '1',
      ORCA_E2E_HOME_DIR: home,
      ORCA_E2E_USER_DATA_DIR: userData,
      [AI_TEST_INSTANCE_ENV]: '1',
      ...(options.realAgents
        ? {}
        : {
            [AI_TEST_CHAT_PATH_ENV]: pathWithOnlyAgentsIn(
              installScriptedAgent(join(userData, 'bin'), options.language),
              process.env.PATH ?? ''
            )
          })
    }
  }
}
