// The one block the manager answers with when asked whether a stopped hand-off chain goes on.
import * as z from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import { readSquadBlock, type SquadBlockResult } from './squad-reply-block'

export const SQUAD_ARBITRATION_FENCE = 'squad-arbitration'
export const SQUAD_ARBITRATION_REASON_MAX = 200
export const SQUAD_ARBITRATION_MESSAGE_MAX = 600

/** Shown on one line, and cut rather than refused: a wordy reason is no wrong decision. */
const reason = () =>
  z
    .string()
    .transform((text) => {
      const line = text.replace(/[\p{Cc}\s]+/gu, ' ').trim()
      return line.length > SQUAD_ARBITRATION_REASON_MAX
        ? `${line.slice(0, SQUAD_ARBITRATION_REASON_MAX - 1)}…`
        : line
    })
    .pipe(z.string().min(1))

export const SquadArbitrationSchema = lazyZodSchema(() =>
  z.discriminatedUnion('decision', [
    z.object({ decision: z.literal('continue'), reason: reason() }).strict(),
    z
      .object({
        decision: z.literal('redirect'),
        /** A member's name, as the room has it. */
        member: z.string().trim().min(1).max(200),
        message: z.string().trim().min(1).max(SQUAD_ARBITRATION_MESSAGE_MAX),
        reason: reason()
      })
      .strict(),
    z.object({ decision: z.literal('escalate'), reason: reason() }).strict()
  ])
)

export type SquadArbitration = z.infer<typeof SquadArbitrationSchema>

/** Every other block in the reply is ignored: this turn may change nothing but the chain. */
export function readSquadArbitration(text: string): SquadBlockResult<SquadArbitration> {
  return readSquadBlock(text, SQUAD_ARBITRATION_FENCE, SquadArbitrationSchema)
}
