import * as z from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import { CleanupSeenSchema } from '../squad/cleanup-seen-schema'

const Id = lazyZodSchema(() => z.string().min(1).max(256))
const Head = lazyZodSchema(() => CleanupSeenSchema.shape.head)
const Path = lazyZodSchema(() => z.string().min(1).max(4096))

export const SquadCleanupGroupsParams = lazyZodSchema(() =>
  z.object({ groupIds: z.array(Id).optional() })
)
export const SquadCleanupProjectParams = lazyZodSchema(() => z.object({ repoId: Id }))
export const SquadCleanupMergeGroupParams = lazyZodSchema(() =>
  z.object({ groupId: Id, head: Head, thenArchive: z.boolean().optional() })
)
export const SquadCleanupMergeCopyParams = lazyZodSchema(() =>
  z.object({ repoId: Id, path: Path, head: Head })
)
export const SquadCleanupCopyParams = lazyZodSchema(() =>
  z.object({ repoId: Id, path: Path, seen: CleanupSeenSchema })
)
export const SquadCleanupWorktreeParams = lazyZodSchema(() =>
  z.object({ repoId: Id, path: Path, seen: CleanupSeenSchema, discard: z.boolean() })
)
export const SquadCleanupBranchParams = lazyZodSchema(() =>
  z.object({ repoId: Id, name: z.string().min(1).max(1024), head: Head, discard: z.boolean() })
)
