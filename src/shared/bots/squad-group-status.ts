// How a group's work stands, as the Squad manager page shows it and the manager is told it.
import * as z from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'

export const SQUAD_GROUP_NEEDS_MAX = 20

/** An item waiting on the owner. */
const SquadGroupNeedSchema = lazyZodSchema(() =>
  z.object({
    uid: z.string(),
    botId: z.string(),
    title: z.string(),
    question: z.string().nullable()
  })
)

export const SquadGroupStatusSchema = lazyZodSchema(() =>
  z.object({
    groupId: z.string(),
    /** Counted as the group's own panel counts them; `planned` holds Waiting too. */
    counts: z.object({
      needsYou: z.number(),
      working: z.number(),
      planned: z.number(),
      done: z.number(),
      /** Every item, snoozed, stale and canceled ones included. */
      total: z.number()
    }),
    /** The longest-waiting first, cut to `SQUAD_GROUP_NEEDS_MAX`. */
    needs: z.array(SquadGroupNeedSchema),
    /** Automatic hand-offs stopped until the owner continues them. */
    paused: z.boolean(),
    /** Why, in this host's language: the manager's advice, or why it gave none. */
    pausedNote: z.string().optional(),
    /** The thread they stopped in; absent in the group's first room, and from an older host. */
    pausedThreadId: z.string().optional(),
    /** Stopped only while the manager decides whether they go on. */
    judging: z.literal(true).optional(),
    /** Its members' chats running a turn now. */
    workingBotIds: z.array(z.string()),
    lastActivityAt: z.number().nullable()
  })
)

export type SquadGroupNeed = z.infer<typeof SquadGroupNeedSchema>
export type SquadGroupStatus = z.infer<typeof SquadGroupStatusSchema>

export const SquadGroupsStatusResultSchema = lazyZodSchema(() =>
  z.object({ groups: z.array(SquadGroupStatusSchema) })
)
