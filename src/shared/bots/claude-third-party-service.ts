import * as z from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'

/** The service Claude Code is set to use instead of Anthropic's, and the model it names there. */
export const ClaudeThirdPartyServiceSchema = lazyZodSchema(() =>
  z.object({ host: z.string(), model: z.string().nullable() })
)
export type ClaudeThirdPartyService = z.infer<typeof ClaudeThirdPartyServiceSchema>

export const SquadClaudeServiceResultSchema = lazyZodSchema(() =>
  z.object({ service: ClaudeThirdPartyServiceSchema.nullable() })
)
