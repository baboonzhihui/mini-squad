import * as z from 'zod'
import { lazyZodSchema } from '../../schema/lazy-zod-schema'

/** `known`: the version the caller holds, so an unchanged picture isn't sent again. */
export const UserAvatarReadParams = lazyZodSchema(() =>
  z.object({ known: z.string().max(64).optional() })
)
