import { EventEmitter } from 'node:events'
import { mkdtemp, readdir, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { WarmCliPool } from './warm-cli-pool'

class FakeWorker extends EventEmitter {
  connected = true
  disconnect = vi.fn(() => {
    this.connected = false
  })
}

let userDataPath: string
let workers: FakeWorker[]
let pool: WarmCliPool

beforeEach(async () => {
  userDataPath = await mkdtemp(join(tmpdir(), 'warm-cli-pool-'))
  workers = []
  pool = new WarmCliPool({
    userDataPath,
    size: 2,
    startWorker: () => {
      const worker = new FakeWorker()
      workers.push(worker)
      return worker
    }
  })
})

afterEach(async () => {
  pool.stop()
  await rm(userDataPath, { recursive: true, force: true })
})

describe('WarmCliPool', () => {
  it('replaces a worker once it takes a command, and leaves that one running on stop', async () => {
    pool.noteActivity()
    await vi.waitFor(() => expect(workers).toHaveLength(2))
    workers[0].emit('message', 'claimed')
    await vi.waitFor(() => expect(workers).toHaveLength(3))
    pool.stop()
    expect(workers.map((worker) => worker.connected)).toEqual([true, false, false])
  })

  it('stops starting workers that keep failing, and leaves no file to wait for', async () => {
    pool.noteActivity()
    // Two start; the first two failures are each retried, the third is not.
    for (const index of [0, 1, 2, 3]) {
      await vi.waitFor(() => expect(workers.length).toBeGreaterThan(index))
      workers[index].emit('exit', 1)
    }
    pool.noteActivity()
    await vi.waitFor(async () => {
      expect(await readdir(join(userDataPath, 'cli-warm'))).toEqual([])
    })
    expect(workers).toHaveLength(4)
  })
})
