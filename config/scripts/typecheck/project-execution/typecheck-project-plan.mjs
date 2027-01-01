import { availableParallelism, totalmem } from 'node:os'

const BYTES_PER_GIB = 1024 ** 3

// Admit by measured peak tsc heap, not cores alone: node+web exceed 16GB runners and OOM looks like lost runner rather than type error.
export const TYPECHECK_PROJECTS = [
  { config: 'config/tsconfig.node.json', heapGib: 7 },
  { config: 'config/tsconfig.tc.web.json', heapGib: 6 },
  { config: 'config/tsconfig.cli.json', heapGib: 2 },
  { config: 'config/tsconfig.tc.bot-evals.json', heapGib: 2 },
  // Root projects exclude workspace package tests; each runs with its package's compiler.
  { config: 'src/packages/process-host/tsconfig.test.json', heapGib: 1 }
]

// Selected only by --project: mobile is a separate install that root checks cannot assume.
export const MOBILE_TYPECHECK_PROJECTS = [
  { config: 'mobile/tsconfig.json', heapGib: 2 },
  { config: 'mobile/tsconfig.test.json', heapGib: 3 }
]

// The OS, node itself, and the runner agent need their share; the rest is what tsc may hold.
export function admissibleHeapGib(totalBytes) {
  return Math.max(1, (totalBytes / BYTES_PER_GIB) * 0.75)
}

// Schedule heaviest first within core/memory budgets; oversized project runs alone so small hosts still progress.
export function planTypecheckBatches(projects, { budgetGib, parallelism }) {
  const pending = [...projects].sort((left, right) => right.heapGib - left.heapGib)
  const batches = []

  while (pending.length > 0) {
    const batch = []
    let claimed = 0

    for (let index = 0; index < pending.length;) {
      const project = pending[index]
      const admit =
        batch.length === 0 || (batch.length < parallelism && claimed + project.heapGib <= budgetGib)

      if (admit) {
        batch.push(project)
        claimed += project.heapGib
        pending.splice(index, 1)
      } else {
        index += 1
      }
    }

    batches.push(batch)
  }

  return batches
}

export function typecheckBatches(projects, { compiler, bunConcurrency, memoryBytes, parallelism }) {
  return planTypecheckBatches(
    compiler === 'native'
      ? projects
      : projects.map((project) => ({ ...project, heapGib: compiler === 'tsrs' ? 7 : 4 })),
    {
      budgetGib: admissibleHeapGib(memoryBytes),
      parallelism:
        compiler === 'bun'
          ? Math.min(parallelism, bunConcurrency)
          : compiler === 'tsrs'
            ? Math.min(parallelism, 2)
            : parallelism
    }
  )
}

// Measured on Windows (bun) to reserve by actual peak instead of flat 4/7 GiB estimates.
const BUN_PROJECT_MEMORY_MIB = {
  'config/tsconfig.node.json': { reserveMiB: 3072, rampMs: 26_000 },
  'config/tsconfig.tc.web.json': { reserveMiB: 2048, rampMs: 10_000 },
  'config/tsconfig.cli.json': { reserveMiB: 640, rampMs: 2_000 },
  'config/tsconfig.tc.bot-evals.json': { reserveMiB: 1024, rampMs: 10_000 },
  'src/packages/process-host/tsconfig.test.json': { reserveMiB: 512, rampMs: 5_000 },
  'mobile/tsconfig.json': { reserveMiB: 2048, rampMs: 15_000 },
  'mobile/tsconfig.test.json': { reserveMiB: 3072, rampMs: 20_000 }
}

export function estimateTypecheckSlot(
  projects,
  { compiler, bunConcurrency = 2, memoryBytes = totalmem(), parallelism = availableParallelism() }
) {
  const batches = typecheckBatches(projects, { compiler, bunConcurrency, memoryBytes, parallelism })
  const projectReserveMiB = (project) => {
    if (compiler === 'bun') {
      return BUN_PROJECT_MEMORY_MIB[project.config]?.reserveMiB ?? project.heapGib * 1024
    }
    return compiler === 'tsrs' ? 7 * 1024 : project.heapGib * 1024
  }
  const projectRampMs = (project) =>
    compiler === 'bun' ? (BUN_PROJECT_MEMORY_MIB[project.config]?.rampMs ?? 15_000) : 26_000
  let reserveMiB = 0
  if (compiler === 'bun' || compiler === 'tsrs') {
    const concurrency = Math.max(0, ...batches.map((batch) => batch.length))
    reserveMiB = projects
      .map(projectReserveMiB)
      .sort((a, b) => b - a)
      .slice(0, concurrency)
      .reduce((sum, value) => sum + value, 0)
  } else {
    reserveMiB = Math.max(
      0,
      ...batches.map((batch) => batch.reduce((sum, project) => sum + projectReserveMiB(project), 0))
    )
  }
  const rampMs = Math.max(0, ...projects.map(projectRampMs))
  const label =
    projects.length === TYPECHECK_PROJECTS.length &&
    projects.every((project, index) => project.config === TYPECHECK_PROJECTS[index].config)
      ? 'pnpm tc'
      : `pnpm tc (${projects
          .map((project) =>
            project.config
              .split('/')
              .at(-1)
              ?.replace(/\.json$/, '')
          )
          .join(', ')})`
  return { label, reserveMiB, rampMs }
}
