import { z } from 'zod'
import { BotNameSchema } from '../bots/bot-record-schemas'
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

const Named = lazyZodSchema(() => z.string().trim().min(1).max(256))
const Room = lazyZodSchema(() => z.object({ group: Named, thread: Named.optional() }))

/** Groups and bots by name or id. */
export const AiAccessGroup = lazyZodSchema(() =>
  z.object({
    action: z.discriminatedUnion('kind', [
      z.object({
        kind: z.literal('create'),
        name: BotNameSchema,
        bots: z.array(Named).min(1).max(32),
        project: Named.optional()
      }),
      z.object({
        kind: z.literal('send'),
        group: Named,
        text: z.string().trim().min(1).max(100_000)
      }),
      Room.extend({
        kind: z.literal('read'),
        limit: z.number().int().min(1).max(100).optional()
      }),
      Room.extend({ kind: z.literal('stop'), bot: Named.optional() })
    ])
  })
)
export type AiGroupAction = z.infer<typeof AiAccessGroup>['action']

/** Tokens of groups by name or id; `main` is a group's first conversation. */
export const AiAccessUsage = lazyZodSchema(() =>
  z.object({
    group: Named.optional(),
    thread: Named.optional(),
    bot: Named.optional(),
    /** Tasks by id, whichever groups they are in. */
    tasks: z.array(z.string().min(1).max(512)).min(1).max(20).optional(),
    since: z.number().nonnegative(),
    until: z.number().nonnegative().optional()
  })
)
export type AiUsageQuery = z.infer<typeof AiAccessUsage>

export const AiAccessStopChat = lazyZodSchema(() => z.object({ id: Named }))

export const AiAccessSeed = lazyZodSchema(() =>
  z.object({ projectIds: z.array(z.string().min(1)).max(8) })
)
