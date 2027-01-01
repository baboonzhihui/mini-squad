import { availableParallelism } from 'node:os'

// Options that always consume the next argument. Anything else is treated as a flag, so an
// unlisted option's value becomes an extra filter: a wider scan, never a missed file.
const VALUE_OPTIONS = new Set([
  '-c',
  '--config',
  '--maxWorkers',
  '--project',
  '--reporter',
  '--outputFile',
  '--shard',
  '--pool',
  '--environment',
  '-t',
  '--testNamePattern',
  '--testTimeout',
  '--hookTimeout',
  '--retry',
  '--bail',
  '--sequence.seed'
])
// Modes where Vitest can select files beyond the command-line filters.
const UNSCOPED_OPTIONS = new Set(['-w', '--watch', '--dir', '-r', '--root', '--related'])

export const RUN_ARGS_ENV = 'ORCA_VITEST_RUN_ARGS'

function resolveMaxWorkersValue(raw, cpus) {
  const percent = /^(\d+(?:\.\d+)?)%$/.exec(raw)
  if (percent) {
    const pct = Number(percent[1])
    return Number.isFinite(pct) && pct > 0 ? Math.max(1, Math.floor((cpus * pct) / 100)) : null
  }
  const value = Number(raw)
  return Number.isInteger(value) && value > 0 ? value : null
}

/** Explicit `--maxWorkers` / `--max-workers` (integer or percentage) before `--`, or null. */
export function parseMaxWorkersOption(args, cpus = availableParallelism()) {
  let result = null
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index]
    if (arg === '--') {
      break
    }
    const match = /^--max-?workers=(.+)$/i.exec(arg)
    if (match) {
      result = resolveMaxWorkersValue(match[1], cpus)
      continue
    }
    if (/^--max-?workers$/i.test(arg) && index + 1 < args.length) {
      result = resolveMaxWorkersValue(args[index + 1], cpus)
      index += 1
    }
  }
  return result
}

/** Replace any existing `--maxWorkers` before `--`, or insert one before `--` (never after it). */
export function applyMaxWorkersArg(args, workers) {
  const flag = `--maxWorkers=${workers}`
  const next = []
  let replaced = false
  let separatorAt = -1
  for (let index = 0; index < args.length; index += 1) {
    const arg = args[index]
    if (separatorAt === -1 && arg === '--') {
      separatorAt = next.length
      next.push(arg)
      continue
    }
    if (separatorAt === -1 && /^--max-?workers=.*$/i.test(arg)) {
      if (!replaced) {
        next.push(flag)
        replaced = true
      }
      continue
    }
    if (separatorAt === -1 && /^--max-?workers$/i.test(arg) && index + 1 < args.length) {
      if (!replaced) {
        next.push(flag)
        replaced = true
      }
      index += 1
      continue
    }
    next.push(arg)
  }
  if (!replaced) {
    if (separatorAt !== -1) {
      next.splice(separatorAt, 0, flag)
    } else {
      next.push(flag)
    }
  }
  return next
}

/** Positional filters of a one-shot `vitest run`, or undefined when it may select any file. */
export function parseRunFilters(args) {
  if (args[0] !== 'run') {
    return undefined
  }
  const filters = []
  for (let index = 1; index < args.length; index += 1) {
    const arg = args[index]
    if (arg === '--') {
      return undefined
    }
    if (!arg.startsWith('-')) {
      filters.push(arg)
      continue
    }
    const name = arg.split('=')[0]
    if (UNSCOPED_OPTIONS.has(name)) {
      return undefined
    }
    if (!arg.includes('=') && VALUE_OPTIONS.has(name)) {
      index += 1
    }
  }
  return filters.length ? filters : undefined
}

// Ignore inherited filters unless argv identifies this runner's own Vitest invocation.
export function readRunFilters(env = process.env, argv = process.argv) {
  const launched = env[RUN_ARGS_ENV]
  if (!launched || launched !== JSON.stringify(argv.slice(2))) {
    return undefined
  }
  return parseRunFilters(argv.slice(2))
}
