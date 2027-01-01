import { readEventLoopSources } from '../process-boundaries/main-blocking-import-graph.mjs'
import { main as checkMainBlockingApi } from '../ratchets/runtime-lifecycle/check-main-blocking-api-ratchet.mjs'
import { main as checkMainBlockingHelper } from '../ratchets/runtime-lifecycle/check-main-blocking-helper-ratchet.mjs'
import { main as checkMainSyncFs } from '../ratchets/runtime-lifecycle/check-main-sync-fs-ratchet.mjs'

const CHECKS = new Map([
  ['main-sync-fs-ratchet', checkMainSyncFs],
  ['main-blocking-api-ratchet', checkMainBlockingApi],
  ['main-blocking-helper-ratchet', checkMainBlockingHelper]
])

const requested = process.argv.slice(2)
const selected = requested.length > 0 ? requested : [...CHECKS.keys()]
const unknown = selected.filter((name) => !CHECKS.has(name))
if (unknown.length > 0) {
  throw new Error(`Unknown main-blocking ratchet(s): ${unknown.join(', ')}`)
}
const root = process.cwd()
const sources = await readEventLoopSources(root)
for (const name of selected) {
  if (await CHECKS.get(name)(root, undefined, sources)) {
    process.exitCode = 1
  }
}
