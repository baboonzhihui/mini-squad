import { runProcessSync, spawnProcess } from '@orca/process-host'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { availableParallelism, totalmem } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { withHeavyCommandSlot } from '../../preflight/heavy-commands/heavy-command-slot.mjs'
import {
  readPinnedBunVersion,
  resolvePinnedBunExecutable
} from '../../tool-invocation/pinned-bun-executable.mjs'
import { resolveTsrsTypecheckCommand, supportsTsrs } from './tsrs-typecheck-compiler.mjs'
import {
  admissibleHeapGib,
  estimateTypecheckSlot,
  MOBILE_TYPECHECK_PROJECTS,
  planTypecheckBatches,
  TYPECHECK_PROJECTS,
  typecheckBatches
} from './typecheck-project-plan.mjs'

export {
  admissibleHeapGib,
  estimateTypecheckSlot,
  MOBILE_TYPECHECK_PROJECTS,
  planTypecheckBatches,
  TYPECHECK_PROJECTS,
  typecheckBatches
}

const repoRoot = fileURLToPath(new URL('../../../..', import.meta.url))

export function resolveProjectCompilerInfo(config, root = repoRoot) {
  const require = createRequire(join(resolve(root, dirname(config)), 'package.json'))
  const manifestPath = require.resolve('typescript/package.json')
  const { bin, version } = JSON.parse(readFileSync(manifestPath, 'utf8'))
  return { program: join(dirname(manifestPath), typeof bin === 'string' ? bin : bin.tsc), version }
}

export function resolveProjectCompiler(config, root = repoRoot) {
  return resolveProjectCompilerInfo(config, root).program
}

// Bun 1.4.3 targets TypeScript 7.0.2; compiler upgrades require a new parity comparison.
export const BUN_TYPESCRIPT_VERSION = '7.0.2'

export function parseTypecheckOptions(args) {
  const options = {
    compiler: 'auto',
    bunConcurrency: 2,
    bunThreads: 4,
    checkers: null,
    projects: TYPECHECK_PROJECTS
  }
  const selected = []
  for (const argument of args) {
    if (/^--compiler=(auto|tsrs|bun|native)$/.test(argument)) {
      options.compiler = argument.slice('--compiler='.length)
    } else if (argument.startsWith('--bun-concurrency=')) {
      options.bunConcurrency = Number(argument.slice('--bun-concurrency='.length))
    } else if (argument.startsWith('--bun-threads=')) {
      options.bunThreads = Number(argument.slice('--bun-threads='.length))
    } else if (argument.startsWith('--checkers=')) {
      options.checkers = Number(argument.slice('--checkers='.length))
    } else if (argument.startsWith('--project=')) {
      const config = argument.slice('--project='.length)
      const project = [...TYPECHECK_PROJECTS, ...MOBILE_TYPECHECK_PROJECTS].find(
        (candidate) => candidate.config === config
      )
      if (!project) {
        throw new Error(`Unknown typecheck project: ${config}`)
      }
      selected.push(project)
    } else {
      throw new Error(`Unknown typecheck option: ${argument}`)
    }
  }
  for (const value of [options.bunConcurrency, options.bunThreads]) {
    if (!Number.isInteger(value) || value < 1 || value > 4) {
      throw new Error('Bun concurrency and threads must be integers from 1 to 4')
    }
  }
  if (options.checkers !== null && (!Number.isInteger(options.checkers) || options.checkers < 1)) {
    throw new Error('Checkers must be a positive integer')
  }
  if (selected.length > 0) {
    options.projects = selected
  }
  return options
}

const NATIVE_COMPILER_HINT = 'pass --compiler=native'

const recoveryAdvice = (action, fallbackHint) =>
  fallbackHint ? `${action}, or ${fallbackHint}.` : `${action}.`

export function resolveTypecheckBunExecutable(root, fallbackHint, execute = runProcessSync) {
  let timeoutMessage
  const executable = resolvePinnedBunExecutable(root, (options) => {
    const result = execute(options)
    if (result.timedOut) {
      timeoutMessage = `Bun version probe timed out after ${options.timeoutMs} ms: ${options.program}. ${recoveryAdvice('Retry when the host is less busy', fallbackHint)}`
    }
    return result
  })
  // Optional Bun callers still fall back; required typechecks must explain a timeout.
  if (timeoutMessage) {
    throw new Error(timeoutMessage)
  }
  return executable
}

export function selectTypecheckCompiler(
  compiler,
  {
    root,
    resolveBunExecutable,
    fallbackHint = NATIVE_COMPILER_HINT,
    platform = process.platform,
    arch = process.arch
  }
) {
  if (compiler === 'auto') {
    compiler = supportsTsrs(platform, arch) ? 'tsrs' : 'bun'
  }
  if (compiler === 'tsrs' && !supportsTsrs(platform, arch)) {
    throw new Error(`tsrs is unavailable on ${platform}/${arch}; use --compiler=bun.`)
  }
  if (compiler === 'native' || compiler === 'tsrs') {
    return { compiler }
  }
  const bunExecutable = resolveBunExecutable(root, fallbackHint)
  if (!bunExecutable) {
    throw new Error(
      `Bun ${readPinnedBunVersion(root)} from devDependencies is missing; ${recoveryAdvice('run pnpm install', fallbackHint)}`
    )
  }
  return { compiler, bunExecutable }
}

// Uncapped tsrs runs ~40 threads on 24 cores; 8 checkers matched its wall time with 16% less CPU under load.
export const TSRS_DEFAULT_CHECKERS = 8

const checkerArgs = (checkers) => (checkers ? ['--checkers', String(checkers)] : [])

export function resolveTypecheckCommand(
  config,
  { compiler, bunExecutable, bunThreads, checkers = null, root }
) {
  if (compiler === 'tsrs') {
    const command = resolveTsrsTypecheckCommand(config, root)
    return {
      ...command,
      args: [...command.args, ...checkerArgs(checkers ?? TSRS_DEFAULT_CHECKERS)]
    }
  }
  const installedCompiler = resolveProjectCompilerInfo(config, root)
  if (compiler === 'bun' && installedCompiler.version !== BUN_TYPESCRIPT_VERSION) {
    throw new Error(
      `Bun CI compiler targets TypeScript ${BUN_TYPESCRIPT_VERSION}, but ${config} resolves ${installedCompiler.version}`
    )
  }
  if (compiler === 'bun') {
    return {
      program: bunExecutable,
      args: ['check', '-p', config, '--threads', String(bunThreads), '--no-pretty', '--all'],
      cwd: root
    }
  }
  return {
    program: process.execPath,
    args: [installedCompiler.program, '--noEmit', '-p', config, ...checkerArgs(checkers)],
    cwd: root
  }
}

function checkProject(
  config,
  { compiler, bunExecutable, bunThreads, checkers, root, spawnCompiler }
) {
  return new Promise((resolve, reject) => {
    const child = spawnCompiler({
      ...resolveTypecheckCommand(config, { compiler, bunExecutable, bunThreads, checkers, root }),
      stdio: 'inherit'
    })
    child.on('error', reject)
    child.on('close', (code, signal) => {
      if (signal) {
        reject(new Error(`${compiler} ${config} exited with signal ${signal}`))
      } else if (code !== 0) {
        reject(new Error(`${compiler} ${config} exited with code ${code}`))
      } else {
        resolve()
      }
    })
  })
}

export async function runTypecheckProjects({
  compiler = 'native',
  bunExecutable = 'bun',
  bunConcurrency = 1,
  bunThreads = 4,
  checkers = null,
  root = repoRoot,
  projects = TYPECHECK_PROJECTS,
  spawnCompiler = spawnProcess,
  memoryBytes = totalmem(),
  parallelism = availableParallelism()
} = {}) {
  const batches = typecheckBatches(projects, { compiler, bunConcurrency, memoryBytes, parallelism })
  if (compiler === 'bun' || compiler === 'tsrs') {
    // Keep a freed compiler slot busy while its peer finishes.
    const pending = batches.flat()
    const failures = []
    let next = 0
    await Promise.all(
      Array.from({ length: Math.max(0, ...batches.map((batch) => batch.length)) }, async () => {
        while (next < pending.length) {
          const index = next++
          try {
            await checkProject(pending[index].config, {
              compiler,
              bunExecutable,
              bunThreads,
              checkers,
              root,
              spawnCompiler
            })
          } catch (reason) {
            failures.push({ index, reason })
          }
        }
      })
    )
    return failures.sort((left, right) => left.index - right.index).map(({ reason }) => reason)
  }
  // Every batch runs even after one fails, so a single broken project still reports the rest.
  const failures = []
  for (const batch of batches) {
    const results = await Promise.allSettled(
      batch.map((project) =>
        checkProject(project.config, {
          compiler,
          bunExecutable,
          bunThreads,
          checkers,
          root,
          spawnCompiler
        })
      )
    )
    for (const result of results) {
      if (result.status === 'rejected') {
        failures.push(result.reason)
      }
    }
  }
  return failures
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const options = parseTypecheckOptions(process.argv.slice(2))
  const selection = selectTypecheckCompiler(options.compiler, {
    root: repoRoot,
    resolveBunExecutable: resolveTypecheckBunExecutable
  })
  const estimate = estimateTypecheckSlot(options.projects, {
    compiler: selection.compiler,
    bunConcurrency: options.bunConcurrency
  })
  const failures = await withHeavyCommandSlot({ root: repoRoot, ...estimate }, () =>
    runTypecheckProjects({ ...options, ...selection })
  )
  if (failures.length > 0) {
    for (const failure of failures) {
      console.error(failure.message ?? failure)
    }
    process.exit(1)
  }
}
