import { describe, expect, it } from 'vitest'
import { RepoWriteLockQueue } from './write-lock-queue'

describe('RepoWriteLockQueue', () => {
  it('serializes concurrent writers in FIFO order on the same repo', async () => {
    const queue = new RepoWriteLockQueue()
    const order: string[] = []

    const first = queue.withWriteLock('/tmp/demo-repo', { botId: 'fe', taskId: 't1' }, async () => {
      order.push('fe:start')
      await new Promise((r) => setTimeout(r, 20))
      order.push('fe:end')
    })

    const second = queue.withWriteLock('/tmp/demo-repo', { botId: 'be', taskId: 't2' }, async () => {
      order.push('be:start')
      order.push('be:end')
    })

    await Promise.all([first, second])
    expect(order).toEqual(['fe:start', 'fe:end', 'be:start', 'be:end'])
    expect(queue.snapshot('/tmp/demo-repo').activeWriter).toBeNull()
  })

  it('allows concurrent readers when no writer is active', async () => {
    const queue = new RepoWriteLockQueue()
    let peak = 0
    let active = 0

    await Promise.all(
      [1, 2, 3].map(() =>
        queue.withReadAccess('/tmp/demo-repo', async () => {
          active += 1
          peak = Math.max(peak, active)
          await new Promise((r) => setTimeout(r, 15))
          active -= 1
        })
      )
    )

    expect(peak).toBe(3)
    expect(queue.snapshot('/tmp/demo-repo').activeReaders).toBe(0)
  })
})
