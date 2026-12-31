// Which code a group works in. Kept beside the group's record, never in it: an edit of the group
// writes its whole record back, and an older build drops fields it doesn't know.
import * as z from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'

/** `preparing`: its local files are being copied. `skipped`: the project's setup script needs its
 *  owner's approval first. `none`: the project has no setup script. */
const BotGroupCopySetupSchema = lazyZodSchema(() =>
  z.object({
    state: z.enum(['preparing', 'running', 'ready', 'failed', 'skipped', 'none']),
    /** Why it failed or was skipped, in the script's own words. */
    detail: z.string().optional()
  })
)

/** The group's own worktree of its project. */
export const BotGroupCopySchema = lazyZodSchema(() =>
  z.object({
    repoId: z.string().min(1),
    path: z.string().min(1),
    branch: z.string().min(1),
    /** The branch it was made from, and merges back into. */
    target: z.string().min(1),
    createdAt: z.number(),
    /** Files the project folder had uncommitted when the copy was made, which it lacks. */
    leftBehind: z.number().int().positive().optional(),
    setup: BotGroupCopySetupSchema
  })
)

const BotGroupMergeSchema = lazyZodSchema(() =>
  z.object({
    /** The to-do that waits for the owner, and what it asks. */
    ask: z
      .object({
        kind: z.enum(['merge', 'conflict']),
        itemUid: z.string().min(1),
        eventId: z.number(),
        /** The branch's commit the owner was asked about. */
        head: z.string().min(1)
      })
      .optional(),
    /** The owner said yes to the work up to this commit. */
    approvedHead: z.string().min(1).optional(),
    /** Merges in a row that met a conflict. */
    conflicts: z.number().int().nonnegative()
  })
)

export const BotGroupCodeSchema = lazyZodSchema(() =>
  z.object({
    /** The owner's switch: work in the project's own folder. */
    directEdit: z.literal(true).optional(),
    /** A group from before copies, with work under way: it finishes that in the project's folder. */
    finishing: z.literal(true).optional(),
    copy: BotGroupCopySchema.optional(),
    merge: BotGroupMergeSchema.optional()
  })
)

export type BotGroupCopySetup = z.infer<typeof BotGroupCopySetupSchema>
export type BotGroupCopy = z.infer<typeof BotGroupCopySchema>
export type BotGroupMerge = z.infer<typeof BotGroupMergeSchema>
export type BotGroupCode = z.infer<typeof BotGroupCodeSchema>

/** The copy the group works in now; undefined while it works in the project's folder. */
export function botGroupCopyInUse(code: BotGroupCode | undefined): BotGroupCopy | undefined {
  return code?.directEdit || code?.finishing ? undefined : code?.copy
}

/** What only the group's copy holds, for the owner about to delete the group. */
export type BotGroupCodeLeft =
  | { state: 'none' }
  | { state: 'saved' }
  | {
      state: 'unsaved'
      uncommitted: number
      unmerged: number
      localFiles: number
      copy: BotGroupCopy
    }
  | { state: 'unknown'; copy: BotGroupCopy }
