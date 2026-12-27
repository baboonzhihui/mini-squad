// The manager's messages as the page shows them, and which of their cards the owner already settled.
import type { SquadBotAction } from '../../../../shared/bots/squad-bot-action'
import type {
  SquadManagerHistoryMessage,
  SquadManagerImage
} from '../../../../shared/bots/squad-manager'
import type { SquadMemoryNote } from '../../../../shared/bots/squad-memory-note'
import { parseSquadManagerReply } from '../../../../shared/bots/squad-manager-reply'
import type { SquadProposal } from '../../../../shared/bots/squad-proposal'

export type SquadCards = { proposal?: SquadProposal; botAction?: SquadBotAction }

export type SquadUiMessage = {
  id: string
  role: 'user' | 'assistant'
  text: string
  /** Without the card blocks a reply carries. */
  displayText: string
  images?: readonly SquadManagerImage[]
  createdAt: number
  /** What a reply asked to change, and where that stands; only the newest waiting one shows a card. */
  card?: { kind: 'group' | 'bots'; state: 'waiting' | 'applied' | 'dismissed' }
  cardError?: string
  cards?: SquadCards
  memory?: SquadMemoryNote
  /** A record of what the manager judged in a group, not something it said here. */
  record?: true
}

const APPLIED_KEY = 'mini-squad:squad-manager:applied-cards:v2'
const DISMISSED_KEY = 'mini-squad:squad-manager:dismissed-cards:v1'
const SETTLED_IDS_LIMIT = 200

function readSettledIds(key: string): Set<string> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
    return new Set(
      Array.isArray(parsed) ? parsed.filter((id): id is string => typeof id === 'string') : []
    )
  } catch {
    return new Set()
  }
}

function markSettled(key: string, id: string): void {
  try {
    const ids = readSettledIds(key).add(id)
    localStorage.setItem(key, JSON.stringify([...ids].slice(-SETTLED_IDS_LIMIT)))
  } catch {
    // Without storage the card comes back next time, still waiting for the owner.
  }
}

export type SettleSquadCard = (id: string, state: 'applied' | 'dismissed') => void

/** The messages once the owner confirmed or canceled the card named `id`, here and on later visits. */
export function settleCard(
  messages: readonly SquadUiMessage[],
  id: string,
  state: 'applied' | 'dismissed'
): SquadUiMessage[] {
  markSettled(state === 'applied' ? APPLIED_KEY : DISMISSED_KEY, id)
  return messages.map((message) => {
    const { cards, card, ...rest } = message
    return card && (cards?.proposal?.proposalId ?? cards?.botAction?.actionId) === id
      ? { ...rest, card: { kind: card.kind, state } }
      : message
  })
}

function cardState(id: string): NonNullable<SquadUiMessage['card']>['state'] {
  return readSettledIds(APPLIED_KEY).has(id)
    ? 'applied'
    : readSettledIds(DISMISSED_KEY).has(id)
      ? 'dismissed'
      : 'waiting'
}

export const WELCOME_MESSAGE_ID = 'welcome'

export function createWelcomeMessage(): SquadUiMessage {
  return {
    id: WELCOME_MESSAGE_ID,
    role: 'assistant',
    text: '',
    displayText:
      '你好，我是你的管家。你可以让我新建或修改 Bot、按需求建群，也可以问我各群做到哪一步了。所有改动都会先给你确认。',
    createdAt: Date.now()
  }
}

export function uiMessageFromHistory(message: SquadManagerHistoryMessage): SquadUiMessage {
  const base = {
    id: message.id,
    role: message.role,
    text: message.text,
    createdAt: message.createdAt
  }
  if (message.role === 'user') {
    return {
      ...base,
      displayText: message.text,
      ...(message.images ? { images: message.images } : {})
    }
  }
  if (message.arbitration) {
    return { ...base, displayText: message.text, record: true }
  }
  // The host names each card itself; the block in the text still carries the model's own id.
  const { proposal, botAction } = message
  const cardError = message.proposalError ?? message.botActionError
  const settled = proposal ? cardState(proposal.proposalId) : cardState(botAction?.actionId ?? '')
  const kind = proposal ? ('group' as const) : botAction ? ('bots' as const) : null
  return {
    ...base,
    displayText: message.displayText ?? parseSquadManagerReply(message.text).displayText,
    ...(kind ? { card: { kind, state: settled } } : {}),
    ...(kind && settled === 'waiting'
      ? {
          cards: {
            ...(proposal ? { proposal } : {}),
            ...(!proposal && botAction ? { botAction } : {})
          }
        }
      : {}),
    ...(cardError ? { cardError } : {}),
    ...(message.memory ? { memory: message.memory } : {})
  }
}

/** The newest card while it still waits; a settled one never uncovers an older one. */
export function lastCardsOf(messages: readonly SquadUiMessage[]): SquadCards {
  return messages.findLast((message) => message.card)?.cards ?? {}
}
