import { statSync } from 'node:fs'
import os from 'node:os'
import { isAbsolute, resolve } from 'node:path'
import { runProcess, runProcessSync, spawnProcess } from '@orca/process-host'
import { hasNoChangedFiles } from './vitest-changed-precheck.mjs'
import {
  applyMaxWorkersArg,
  parseMaxWorkersOption,
  parseRunFilters,
  RUN_ARGS_ENV
} from './vitest-run-filters.mjs'
import { localModuleCacheEnv } from '../module-cache/vitest-local-module-cache.mjs'
import { createRunTempDirectory } from './vitest-run-temp-directory.mjs'
import { createVitestZodBundle } from '../module-cache/vitest-zod-bundle.mjs'
import {
  acquireHeavyCommandSlot,
  createVitestSlotChooser,
  defaultVitestMaxWorkers
} from '../../preflight/heavy-commands/heavy-command-slot.mjs'
import {
  checkBunVersion,
  probeBunVersion,
  readPinnedBunVersion,
  resolvePinnedBunExecutable
} from '../../tool-invocation/pinned-bun-executable.mjs'

const root = resolve(import.meta.dirname, '../../../..')
const vitestArgs = process.argv.slice(2)
const TEST_FILE_PATTERN = /\.(?:test|spec)\.[cm]?[jt]sx?$/i

const FORWARDED_SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP']

function isConcreteTestFile(filter) {
  // Bare filenames like `index.test.ts` act as substring filters in Vitest and match many files.
  if (!isAbsolute(filter) && !filter.includes('/') && !filter.includes('\\')) {
    return false
  }
  if (!TEST_FILE_PATTERN.test(filter)) {
    return false
  }
  try {
    return statSync(isAbsolute(filter) ? filter : resolve(root, filter)).isFile()
  } catch {
    return false
  }
}

function explicitTestFileCount(args) {
  const filters = parseRunFilters(args)
  if (!filters || filters.some((filter) => !isConcreteTestFile(filter))) {
    return null
  }
  return filters.length
}

function waitForVitest(spec) {
  return new Promise((resolve, reject) => {
    const child = spawnProcess(spec)
    // Stay alive until Vitest exits so the run directory is removed after its last write.
    // A terminal sends SIGINT and SIGHUP to the whole group; forward them only if Vitest missed them.
    const forward = (signal) => {
      if (signal === 'SIGTERM') {
        child.kill(signal)
        return
      }
      setTimeout(() => {
        if (child.exitCode === null && child.signalCode === null) {
          child.kill(signal)
        }
      }, 1000).unref()
    }
    for (const signal of FORWARDED_SIGNALS) {
      process.on(signal, forward)
    }
    const settle = () => {
      for (const signal of FORWARDED_SIGNALS) {
        process.off(signal, forward)
      }
    }
    child.on('error', (error) => {
      settle()
      reject(error)
    })
    child.on('close', (code, signal) => {
      settle()
      resolve(code ?? (signal ? 128 + (os.constants.signals[signal] ?? 0) : 1))
    })
  })
}

async function runVitest() {
  const pinnedBun = resolvePinnedBunExecutable(root, runProcessSync)
  const bunCheck = pinnedBun
    ? { ok: true }
    : checkBunVersion(probeBunVersion('bun', root, runProcessSync), readPinnedBunVersion(root))
  if (bunCheck.message) {
    console.error(bunCheck.message)
  }
  if (!bunCheck.ok) {
    return 1
  }
  let runTemp
  let slot
  try {
    const explicitMaxWorkers = parseMaxWorkersOption(vitestArgs)
    const fileCount = explicitTestFileCount(vitestArgs)
    const defaultMax = defaultVitestMaxWorkers()
    slot = await acquireHeavyCommandSlot({
      root,
      label: fileCount === 1 ? 'pnpm test (1 file)' : 'pnpm test',
      chooseNeed: createVitestSlotChooser({
        explicitMaxWorkers,
        explicitFileCount: fileCount,
        maxWorkers: defaultMax
      })
    })
    const effectiveArgs =
      !slot.skipped && !slot.inherited && slot.meta?.shrunk && slot.meta.workers
        ? applyMaxWorkersArg(vitestArgs, slot.meta.workers)
        : vitestArgs
    const zodBundle = createVitestZodBundle(root)
    const moduleCacheEnv = await localModuleCacheEnv(root)
    runTemp = createRunTempDirectory()
    return await waitForVitest({
      program: pinnedBun ?? 'bun',
      args: ['--bun', resolve(root, 'node_modules/vitest/vitest.mjs'), ...effectiveArgs],
      cwd: root,
      env: {
        ...process.env,
        ...runTemp?.env,
        ...moduleCacheEnv,
        ...slot.env,
        ORCA_BACKGROUND_LAUNCH: '1',
        ORCA_TEST_NODE_EXECUTABLE: process.execPath,
        ORCA_TEST_NODE_VERSION: process.versions.node,
        ORCA_UNIT_ZOD_BUNDLE: zodBundle.path,
        [RUN_ARGS_ENV]: JSON.stringify(effectiveArgs),
        // The config's TypeScript and CommonJS package scope are intended; the notice is noise.
        VITE_CONFIG_NATIVE_IGNORE_WARNING: 'true'
      },
      stdio: 'inherit'
    })
  } catch (error) {
    console.error('Could not prepare or start Vitest:', error)
    return 1
  } finally {
    slot?.release()
    runTemp?.remove()
  }
}

if (await hasNoChangedFiles(vitestArgs, root, runProcess)) {
  // Vitest's own result for this case, without paying its startup.
  console.log('No changed files found, exiting with code 0')
} else {
  process.exitCode = await runVitest()
}
