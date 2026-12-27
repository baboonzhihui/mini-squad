// What the manager's chat starts from, and which engine it last ran on in this window.
import { isBotAgent, type BotAgent } from '../../../../shared/bot-types'
import { BotLaunchSchema, type BotLaunch } from '../../../../shared/bots/bot-launch'
import type {
  SquadManagerHistory,
  SquadManagerImage,
  SquadManagerStatus
} from '../../../../shared/bots/squad-manager'
import { createNonSecureContextUuid } from '../../../../shared/identifiers/non-secure-context-uuid'
import { fetchSquadManagerHistory, fetchSquadManagerStatus } from './squad-manager-contract'
import {
  createWelcomeMessage,
  lastCardsOf,
  uiMessageFromHistory,
  type SquadCards,
  type SquadUiMessage
} from './squad-manager-messages'

/** One message to the manager: its words and the images they name. */
export type SquadManagerPrompt = { text: string; images?: readonly SquadManagerImage[] }

export type SendErrorState = {
  code?: string
  message: string
  prompt: SquadManagerPrompt
}

export function createUserUiMessage({ text, images }: SquadManagerPrompt): SquadUiMessage {
  return {
    id: createNonSecureContextUuid(),
    role: 'user',
    text,
    displayText: text,
    ...(images ? { images } : {}),
    createdAt: Date.now()
  }
}

const MANAGER_AGENT_SETUP_STORAGE_KEY = 'mini-squad:manager-agent-setup:v1'

export type ManagerAgentSetup = {
  agent: BotAgent
  launch?: BotLaunch
}

export function resolveManagerLaunchParam(
  serverSetup: { agent: BotAgent | null; launch?: BotLaunch },
  agent: BotAgent | null,
  currentLaunch: BotLaunch | undefined
): BotLaunch | null | undefined {
  if (currentLaunch !== undefined) {
    return currentLaunch
  }
  return agent !== null && serverSetup.agent === agent && serverSetup.launch !== undefined
    ? null
    : undefined
}

export function pickInitialManagerSetup(
  agents: readonly BotAgent[],
  fallbackEngine: BotAgent | null,
  fallbackLaunch: BotLaunch | undefined
): { engine: BotAgent | null; launch: BotLaunch | undefined } {
  const draft = readManagerAgentSetupDraft()
  if (draft && agents.includes(draft.agent)) {
    return { engine: draft.agent, launch: draft.launch }
  }
  return { engine: fallbackEngine, launch: fallbackLaunch }
}

export function readManagerAgentSetupDraft(): ManagerAgentSetup | null {
  try {
    const raw = localStorage.getItem(MANAGER_AGENT_SETUP_STORAGE_KEY)
    if (!raw) {
      return null
    }
    const parsed: unknown = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') {
      return null
    }
    const record = parsed as Record<string, unknown>
    if (typeof record.agent !== 'string' || !isBotAgent(record.agent)) {
      return null
    }
    const launch =
      record.launch !== undefined ? BotLaunchSchema.safeParse(record.launch) : undefined
    return launch?.success ? { agent: record.agent, launch: launch.data } : { agent: record.agent }
  } catch {
    return null
  }
}

export function writeManagerAgentSetupDraft(setup: ManagerAgentSetup): void {
  try {
    localStorage.setItem(
      MANAGER_AGENT_SETUP_STORAGE_KEY,
      JSON.stringify({ agent: setup.agent, ...(setup.launch ? { launch: setup.launch } : {}) })
    )
  } catch {
    // Ignore storage quota/access errors.
  }
}

export type SquadManagerBootstrap = {
  status: SquadManagerStatus
  engine: BotAgent | null
  launch: BotLaunch | undefined
  messages: SquadUiMessage[]
  cards: SquadCards
  /** The question being answered right now. */
  answering: SquadManagerPrompt | null
  /** The last question, when it never got an answer. */
  unanswered: SquadManagerPrompt | null
}

export function interpretBootstrap(
  status: SquadManagerStatus,
  history: SquadManagerHistory
): SquadManagerBootstrap {
  const engine = status.engine ?? status.defaultAgent ?? status.agents[0] ?? null
  const launch =
    engine !== null && status.engine === engine
      ? (status.launch ?? (history.agent === engine ? history.launch : undefined))
      : undefined
  const loaded = history.messages.map(uiMessageFromHistory)
  const last = loaded.findLast((message) => !message.record)
  const question = last?.role === 'user' ? last : null
  let answering: SquadManagerPrompt | null = null
  if (history.answering !== undefined) {
    // The saved question also names its images, which a retry sends again.
    answering = question?.text === history.answering ? question : { text: history.answering }
    if (answering !== question) {
      loaded.push(createUserUiMessage(answering))
    }
  }
  return {
    status,
    engine,
    launch,
    messages: last ? loaded : [createWelcomeMessage(), ...loaded],
    cards: lastCardsOf(loaded),
    answering,
    unanswered: answering === null ? question : null
  }
}

export async function fetchSquadManagerBootstrap(): Promise<SquadManagerBootstrap> {
  const [status, history] = await Promise.all([
    fetchSquadManagerStatus(),
    fetchSquadManagerHistory()
  ])
  return interpretBootstrap(status, history)
}
