// What a bot's own chat asks of its host, and its owner of its tidy-ups.
import * as z from 'zod'
import { lazyZodSchema } from '../schema/lazy-zod-schema'
import { OFFER_SOURCES } from '../bots/bot-connector-offer'
import { requiredString } from './rpc-param-primitives'

/** `orca bot connectors --offer`: the bot asks Orca to show its owner a Connect card in this chat. */
export const BotConnectorOffer = lazyZodSchema(() =>
  z
    .object({
      callerSessionId: requiredString('Run this from your chat.'),
      source: z.enum(OFFER_SOURCES),
      workspace: z.string().trim().min(1).max(200).optional()
    })
    .refine((offer) => offer.source !== 'google' || offer.workspace === undefined, {
      message: 'Google takes no --workspace.',
      path: ['workspace']
    })
)

export type BotConnectorOfferParams = z.infer<typeof BotConnectorOffer>

export const BotConnectors = lazyZodSchema(() =>
  z.object({
    callerSessionId: requiredString("Run this from a bot's chat.")
  })
)

/** How a bot request on a card in the owner's chat stands. */
export const BotRequestOutcomeParams = lazyZodSchema(() =>
  z.object({
    messageId: requiredString('Missing messageId'),
    /** Asked of an agent on a paired computer: read from this host's own record of the ask. */
    onClient: z.boolean().optional()
  })
)

/** Read a bot's Tidy-up, or start one now. */
export const BotTidyUpAct = lazyZodSchema(() =>
  z.object({ botId: requiredString('Missing bot id') })
)

/** Undo the tidy-up the owner reviewed, by its History row; a newer one is never undone in its place. */
export const BotTidyUpUndo = lazyZodSchema(() =>
  z.object({
    botId: requiredString('Missing bot id'),
    rowId: requiredString('Missing row id')
  })
)
