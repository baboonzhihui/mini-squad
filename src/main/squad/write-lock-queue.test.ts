import { describe, expect, it, vi } from 'vitest'
import { RepoWriteLockQueue } from './write-lock-queue'

describe('RepoWriteLockQueue', () => {
  it('serializes concurrent writers in FIFO order on the same repo', async () => {
    const queue = new RepoWriteLockQueue()
    const order: string[] = []
    const gate = Promise.withResolvers<void>()

    const first = queue.withWriteLock('/tmp/demo-repo', { botId: 'fe', taskId: 't1' }, async () => {
      order.push('fe:start')
      await gate.promise
      order.push('fe:end')
    })

    const second = queue.withWriteLock(
      '/tmp/demo-repo',
      { botId: 'be', taskId: 't2' },
      async () => {
        order.push('be:start')
        order.push('be:end')
      }
    )

    await vi.waitFor(() => expect(order).toEqual(['fe:start']))
    gate.resolve()
    await Promise.all([first, second])
    expect(order).toEqual(['fe:start', 'fe:end', 'be:start', 'be:end'])
    expect(queue.snapshot('/tmp/demo-repo').activeWriter).toBeNull()
  })

  it('allows concurrent readers when no writer is active', async () => {
    const queue = new RepoWriteLockQueue()
    const gate = Promise.withResolvers<void>()

    const reads = [1, 2, 3].map(() => queue.withReadAccess('/tmp/demo-repo', () => gate.promise))
    await vi.waitFor(() => expect(queue.snapshot('/tmp/demo-repo').activeReaders).toBe(3))
    gate.resolve()
    await Promise.all(reads)

    expect(queue.snapshot('/tmp/demo-repo').activeReaders).toBe(0)
  })
})
