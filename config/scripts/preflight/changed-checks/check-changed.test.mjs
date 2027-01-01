import { execFileSync } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  rmSync,
  symlinkSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { runProcess } from '@orca/process-host'
import { buildWindowsCmdShimCommandLine } from '@orca/process-host/windows-command-line'
import { afterEach, beforeEach, expect, it } from 'vitest'
import { buildTasks, chunkMobileTestFiles, runTask } from './check-changed.mjs'
import { runMobileTests, unreportedMobileTests } from './check-changed-mobile-tests.mjs'
import { planChangedChecks } from './check-changed-selection.mjs'

const repo = path.resolve(import.meta.dirname, '../../../..')
const shared = 'src/shared/device-key-proof.ts'
const mobileTest = 'src/device-key-proof.test.ts'
const mobileVitest = 'mobile/node_modules/vitest/vitest.mjs'
const nativeRuntime = 'config/scripts/native-build/node-addons/ensure-native-runtime.mjs'
const rootVitest = 'config/scripts/test-runtime/execution-policy/run-vitest.mjs'
let root

function write(file, source = '') {
  const target = path.join(root, file)
  mkdirSync(path.dirname(target), { recursive: true })
  writeFileSync(target, source)
}

function context() {
  return {
    root,
    env: { ...process.env, ORCA_BACKGROUND_LAUNCH: '1' },
    runProcess,
    stepTimeoutMs: 10_000
  }
}

function unitTask(unitTests, transitive = false) {
  return buildTasks(
    root,
    { unitTests, typecheckProjects: [], staticAnalysis: false, checks: [] },
    { files: [], mergeBase: 'base', maxWorkers: '2', transitive }
  )[0]
}

function writeMobileReporter() {
  write(
    mobileVitest,
    `import { writeFileSync } from 'node:fs'
    import path from 'node:path'
    const output = process.argv.find((arg) => arg.startsWith('--outputFile='))
    const file = ${JSON.stringify(mobileTest)}
    writeFileSync(output.slice('--outputFile='.length), JSON.stringify({
      testResults: process.argv.includes('./' + file) ? [{ name: path.resolve(file) }] : []
    }))`
  )
}

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'orca-changed-test-'))
})

afterEach(() => rmSync(root, { recursive: true, force: true }))

it.each(['direct imports', 'related', 'explicit paths'])(
  'routes mobile tests selected by %s through mobile Vitest',
  async (selection) => {
    symlinkSync(path.join(repo, 'node_modules'), path.join(root, 'node_modules'), 'junction')
    execFileSync('git', ['init', '-q'], { cwd: root })
    write(shared)
    write(`mobile/${mobileTest}`, "import '../../src/shared/device-key-proof'")
    execFileSync('git', ['add', '--', shared, `mobile/${mobileTest}`], { cwd: root })
    writeMobileReporter()
    write(nativeRuntime)
    write(rootVitest, "if (process.argv.some((arg) => arg.startsWith('mobile/'))) process.exit(42)")
    const related = selection === 'explicit paths' ? [`mobile/${mobileTest}`] : [shared]
    const task = unitTask({ related, colocated: [] }, selection === 'related')
    const result = await runTask(task, context())
    expect(result.ok, result.output).toBe(true)
    rmSync(path.join(root, mobileVitest))
    const missingVitest = await runTask(task, context())
    expect(missingVitest.ok).toBe(false)
    expect(missingVitest.output).toContain('pnpm --dir mobile install --frozen-lockfile')
  }
)

it('fails a shared change whose mobile typecheck cannot run', async () => {
  const { mobileTypecheck } = planChangedChecks([shared], {
    scriptsDir: path.join(repo, 'config/scripts'),
    listDirectory: () => [],
    readVersions: () => [null, null]
  })
  const task = buildTasks(
    root,
    {
      mobileTypecheck,
      unitTests: { related: [], colocated: [] },
      typecheckProjects: [],
      staticAnalysis: false,
      checks: []
    },
    { files: [shared], mergeBase: 'base' }
  )[0]
  const result = await runTask(task, context())
  expect(result.ok).toBe(false)
  expect(result.output).toContain('mobile typecheck NOT CHECKED')
})

it('rejects a successful mobile run that omits a selected file', async () => {
  writeMobileReporter()
  await expect(
    runMobileTests(context(), [mobileTest, 'src/dropped.test.ts'], '--maxWorkers=2')
  ).rejects.toThrow('Mobile Vitest did not report these selected files:\nsrc/dropped.test.ts')
})

it('rejects a successful mobile run with no JSON report', async () => {
  write(mobileVitest)
  await expect(runMobileTests(context(), [mobileTest], '--maxWorkers=2')).rejects.toThrow(
    'Could not read the mobile Vitest JSON report'
  )
})

it('continues later root chunks after a failed chunk, with native runtime as a prerequisite', async () => {
  symlinkSync(path.join(repo, 'node_modules'), path.join(root, 'node_modules'), 'junction')
  const files = Array.from(
    { length: 240 },
    (_, index) => `src/${String(index).padStart(3, '0')}-${'a'.repeat(95)}.test.ts`
  )
  for (const file of files) {
    write(file)
  }
  write(
    rootVitest,
    `import { writeFileSync } from 'node:fs'
    if (process.argv.includes(${JSON.stringify(files[0])})) process.exit(42)
    if (process.argv.includes(${JSON.stringify(files.at(-1))})) writeFileSync('last-chunk-ran', '')`
  )
  const task = unitTask({ related: files, colocated: [] })
  write(nativeRuntime)
  const failedChunk = await runTask(task, context())
  const lastChunkMarker = path.join(root, 'last-chunk-ran')
  expect(failedChunk.ok).toBe(false)
  expect(failedChunk.output).toContain('exited with code 42')
  expect(existsSync(lastChunkMarker)).toBe(true)
  rmSync(lastChunkMarker)
  write(nativeRuntime, 'process.exit(43)')
  const failedPrerequisite = await runTask(task, context())
  expect(failedPrerequisite.ok).toBe(false)
  expect(failedPrerequisite.output).toContain('exited with code 43')
  expect(existsSync(lastChunkMarker)).toBe(false)
})

it('keeps the mobile-only diff unit-test skip policy', () => {
  const plan = planChangedChecks([`mobile/${mobileTest}`], {
    scriptsDir: path.join(repo, 'config', 'scripts')
  })
  expect(plan.unitTests).toEqual({ related: [], colocated: [] })
})

it('selects the check-changed suite when only the mobile test helper changes', () => {
  const plan = planChangedChecks(
    ['config/scripts/preflight/changed-checks/check-changed-mobile-tests.mjs'],
    {
      scriptsDir: path.join(repo, 'config', 'scripts'),
      listDirectory: (directory) => readdirSync(path.join(repo, directory))
    }
  )
  expect(plan.unitTests).toEqual({
    related: [],
    colocated: ['config/scripts/preflight/changed-checks/check-changed.test.mjs']
  })
})

it('compares Windows report paths across different separators and drive/path casing', () => {
  const missing = unreportedMobileTests(
    'C:\\Dev\\Orca\\mobile',
    [mobileTest, 'src/dropped.test.ts'],
    { testResults: [{ name: 'c:/dev/ORCA/mobile/SRC/device-key-proof.test.ts' }] },
    'win32'
  )
  expect(missing).toEqual(['src/dropped.test.ts'])
})

it('keeps Windows chunks under the escaped cmd.exe limit without dropping paths', () => {
  const files = Array.from({ length: 550 }, (_, index) =>
    index % 2 === 0
      ? `src/${index}/100% done ^x! (a&b) "quoted" 🐋.test.ts`
      : `src/${index}/${'%'.repeat(40)} "\\\\".test.ts`
  )
  const chunks = chunkMobileTestFiles(files, 'win32')
  expect(chunks.flat()).toEqual(files)
  const command = 'C:\\Users\\Build Agent (CI)\\AppData\\Roaming\\npm\\pnpm.cmd'
  const report = 'C:\\Users\\Build Agent (CI)\\AppData\\Local\\Temp\\orca-mobile\\results.json'
  for (const chunk of chunks) {
    const line = buildWindowsCmdShimCommandLine(command, [
      '--dir',
      'mobile',
      'test',
      '--maxWorkers=2',
      '--reporter=default',
      '--reporter=json',
      `--outputFile=${report}`,
      ...chunk.map((file) => `./${file}`)
    ])
    expect(`cmd.exe ${line}`.length).toBeLessThanOrEqual(8191)
  }
})

it('merges selected main-blocking ratchets into one run and keeps esbuild checks off the serial lane', () => {
  const scriptsDir = path.join(repo, 'config', 'scripts')
  const sharedPlan = planChangedChecks(['src/main/index.ts'], { scriptsDir })
  const merged = sharedPlan.checks.filter((check) => check.name.startsWith('main-blocking'))
  expect(merged).toEqual([
    {
      name: 'main-blocking ratchets (main-blocking-api-ratchet, main-blocking-helper-ratchet, main-sync-fs-ratchet)',
      args: [
        'config/scripts/static-analysis/ratchet-runner/run-main-blocking-ratchets.mjs',
        'main-blocking-api-ratchet',
        'main-blocking-helper-ratchet',
        'main-sync-fs-ratchet'
      ]
    }
  ])

  const singlePlan = planChangedChecks(['src/renderer/src/App.tsx'], { scriptsDir })
  expect(singlePlan.checks.map((check) => check.name)).toContain('main-blocking-api-ratchet')
  expect(singlePlan.checks.some((check) => check.name.startsWith('main-blocking ratchets ('))).toBe(
    false
  )

  const tasks = buildTasks(
    root,
    {
      unitTests: { related: [], colocated: [] },
      typecheckProjects: [],
      staticAnalysis: false,
      checks: [
        merged[0],
        { name: 'runtime-electron-ratchet', args: ['runtime-electron.mjs'] },
        { name: 'rpc params catalog', args: ['rpc-catalog.mjs', '--check'] },
        { name: 'e2e-typecheck-ratchet', args: ['e2e-typecheck.mjs'] }
      ]
    },
    { files: [], mergeBase: 'base' }
  )
  expect(tasks.map((task) => [task.name, task.heavy, task.heavySlot?.reserveMiB])).toEqual([
    [merged[0].name, false, 4000],
    ['runtime-electron-ratchet', false, 2800],
    ['rpc params catalog', false, 1200],
    ['e2e-typecheck-ratchet', true, 2048]
  ])
})

it('selects the three desktop localization checks only for their real inputs without heavy slots', () => {
  const scriptsDir = path.join(repo, 'config', 'scripts')
  const namesOf = (files) => planChangedChecks(files, { scriptsDir }).checks.map((c) => c.name)

  const renderer = namesOf(['src/renderer/src/App.tsx'])
  expect(renderer).toContain('localization extraction')
  expect(renderer).toContain('localization runtime catalog')
  expect(renderer).toContain('localization coverage')

  const mainOnly = namesOf(['src/main/index.ts'])
  expect(mainOnly).toContain('localization extraction')
  expect(mainOnly).toContain('localization runtime catalog')
  expect(mainOnly).not.toContain('localization coverage')

  const baseline = namesOf(['config/localization-unreferenced-baseline.json'])
  expect(baseline).toContain('localization extraction')
  expect(baseline).toContain('localization runtime catalog')
  expect(baseline).not.toContain('localization coverage')

  expect(namesOf(['config/localization-pending-translation.json'])).toContain(
    'localization coverage'
  )
  expect(namesOf(['config/localization-coverage-allowlist.json'])).toContain(
    'localization coverage'
  )
  expect(namesOf(['config/i18next.config.ts'])).toContain('localization extraction')

  const unrelated = namesOf(['README.md'])
  expect(unrelated).not.toContain('localization extraction')
  expect(unrelated).not.toContain('localization runtime catalog')
  expect(unrelated).not.toContain('localization coverage')

  const selected = planChangedChecks(['src/renderer/src/i18n/locales/en.json'], {
    scriptsDir
  }).checks.filter((check) =>
    ['localization extraction', 'localization runtime catalog', 'localization coverage'].includes(
      check.name
    )
  )
  const tasks = buildTasks(
    root,
    {
      unitTests: { related: [], colocated: [] },
      typecheckProjects: [],
      staticAnalysis: false,
      checks: selected
    },
    { files: [], mergeBase: 'base' }
  )
  expect(tasks.map((task) => [task.name, task.heavy, task.heavySlot])).toEqual([
    ['localization extraction', false, undefined],
    ['localization runtime catalog', false, undefined],
    ['localization coverage', false, undefined]
  ])
})
