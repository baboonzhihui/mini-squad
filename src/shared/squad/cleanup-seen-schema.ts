import * as z from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'

const Count = lazyZodSchema(() => z.number().int().nonnegative())

/** `CleanupSeen` as a client sends it back with a delete. */
export const CleanupSeenSchema = lazyZodSchema(() =>
  z.object({
    head: z.string().regex(/^[0-9a-f]{40,64}$/),
    checkout: z.discriminatedUnion('state', [
      z.object({ state: z.literal('read'), uncommitted: Count, localFiles: Count }),
      z.object({ state: z.literal('unknown') })
    ])
  })
)
