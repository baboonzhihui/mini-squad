// Which Squad a test window runs: the source project being worked on, or the installed app.
import { existsSync, readFileSync, statSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { getPackagedElectronExecutable } from '../../runtime/app-launch/packaged-cli-interpreter'
import { RuntimeClientError } from '../../runtime/connection/types'

const SOURCE_PACKAGE_NAME = 'mini-squad'
const BUILD_COMMANDS = '`pnpm build:cli` and `pnpm build:electron-vite`'

export type TestWindowApp = {
  source: 'project' | 'installed'
  program: string
  args: string[]
  cwd?: string
  /** When a project was last built, since that is the code a test sees. */
  builtAt?: string
}

function readPackageName(directory: string): string | null {
  try {
    return JSON.parse(readFileSync(join(directory, 'package.json'), 'utf8')).name ?? null
  } catch {
    return null
  }
}

export function findSourceProject(from: string): string | null {
  for (let directory = resolve(from); ; directory = dirname(directory)) {
    // An installed app has the package name too, but not the sources.
    if (
      readPackageName(directory) === SOURCE_PACKAGE_NAME &&
      existsSync(join(directory, 'src', 'main', 'index.ts'))
    ) {
      return directory
    }
    if (dirname(directory) === directory) {
      return null
    }
  }
}

function projectApp(root: string): TestWindowApp {
  const main = join(root, 'out', 'main', 'index.js')
  if (!existsSync(main)) {
    throw new RuntimeClientError(
      'invalid_argument',
      `${root} is not built. Run ${BUILD_COMMANDS} there, then start the test window again.`
    )
  }
  // Outside Electron, the package exports its executable's path.
  const program: unknown = createRequire(join(root, 'package.json'))('electron')
  if (typeof program !== 'string') {
    throw new RuntimeClientError('invalid_argument', `Electron is not installed in ${root}.`)
  }
  return {
    source: 'project',
    program,
    args: [root],
    cwd: root,
    builtAt: statSync(main).mtime.toISOString()
  }
}

function installedApp(): TestWindowApp {
  if (!__dirname.includes('app.asar.unpacked')) {
    throw new RuntimeClientError(
      'invalid_argument',
      'This command does not come from an installed Squad. Use the source project instead.'
    )
  }
  return {
    source: 'installed',
    program: getPackagedElectronExecutable() ?? process.execPath,
    args: []
  }
}

export function resolveTestWindowApp(options: {
  source?: 'project' | 'installed'
  project?: string
  cwd: string
}): TestWindowApp {
  if (options.source === 'installed') {
    return installedApp()
  }
  const root = findSourceProject(options.project ?? options.cwd)
  if (root) {
    return projectApp(root)
  }
  if (options.source === 'project' || options.project) {
    throw new RuntimeClientError(
      'invalid_argument',
      `No Squad source project at ${options.project ?? options.cwd}. Pass \`project\`, its folder.`
    )
  }
  return installedApp()
}
