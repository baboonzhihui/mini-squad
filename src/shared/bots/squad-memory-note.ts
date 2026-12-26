// What the manager keeps or drops from its own memory because its owner said so; the host writes it.
import * as z from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import { BotNameSchema } from './bot-record-schemas'
import { singleLine } from './squad-bot-definition'

export const SQUAD_MEMORY_FENCE = 'squad-memory'

const facts = () => z.array(singleLine(300)).max(5).default([])

export const SquadMemoryNoteSchema = lazyZodSchema(() =>
  z.object({
    remember: facts(),
    forget: facts(),
    /** The name its owner just gave the manager. */
    name: BotNameSchema.optional(),
    /** Why the host could not give it that name; never the model's to write. */
    nameError: z.string().optional()
  })
)
export type SquadMemoryNote = z.infer<typeof SquadMemoryNoteSchema>
