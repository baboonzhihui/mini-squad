import { z } from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'

const Size = lazyZodSchema(() => z.number().int().min(320).max(4096))
const Ref = lazyZodSchema(() =>
  z.string().regex(/^@e\d+$/, 'Use a ref from the latest snapshot, such as @e12.')
)

export const AiAccessEmpty = lazyZodSchema(() => z.object({}))

export const AiAccessScreenshot = lazyZodSchema(() =>
  z.object({
    region: z
      .object({
        x: z.number().min(0),
        y: z.number().min(0),
        width: z.number().positive(),
        height: z.number().positive()
      })
      .optional()
  })
)

export const AiAccessActivity = lazyZodSchema(() =>
  z.object({ since: z.number().nonnegative().optional() })
)

export const AiAccessAct = lazyZodSchema(() =>
  z.object({
    action: z.discriminatedUnion('kind', [
      z.object({
        kind: z.literal('click'),
        ref: Ref,
        button: z.enum(['left', 'right']).optional(),
        clicks: z.number().int().min(1).max(3).optional()
      }),
      z.object({
        kind: z.literal('type'),
        ref: Ref.optional(),
        text: z.string().max(20_000),
        replace: z.boolean().optional(),
        submit: z.boolean().optional()
      }),
      z.object({ kind: z.literal('key'), keys: z.string().min(1).max(64) }),
      z.object({
        kind: z.literal('scroll'),
        ref: Ref.optional(),
        x: z.number().optional(),
        y: z.number().optional()
      }),
      z.object({ kind: z.literal('resize'), width: Size, height: Size })
    ])
  })
)

export const AiAccessWait = lazyZodSchema(() =>
  z.object({
    text: z.string().min(1).max(500),
    gone: z.boolean().optional(),
    timeoutMs: z.number().int().min(0).max(60_000).optional()
  })
)

export const AiAccessSeed = lazyZodSchema(() =>
  z.object({ projectIds: z.array(z.string().min(1)).max(8) })
)
