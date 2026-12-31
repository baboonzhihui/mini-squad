import { z } from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'

export const InstallAiProvider = lazyZodSchema(() => z.object({ id: z.string().min(1).max(64) }))

export const UninstallAiProvider = lazyZodSchema(() =>
  z.object({
    id: z.string().min(1).max(64),
    /** Also forget the logins and keys Squad saved for it. */
    clearSignIn: z.boolean().optional()
  })
)
