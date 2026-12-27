// One question to the manager outside its chat: a conversation of its own that only replies, with no
// tools, so words from a group can never act through the manager's full access.
import { randomUUID } from 'node:crypto'
import type { Bot, BotAgent } from '../../shared/bot-types'
import type { BotGroupHandoffFailure } from '../../shared/bots/bot-group-handoff-hold'
import { OWNER_ACTS_FOR } from '../../shared/bots/bot-acts-for'
import { botTurns, runtimeBotAutomationSessions } from '../bots/bot-automation-sessions'
import { stopUntilIdle } from '../bots/bot-background-run'
import { watchBotTurnEnds } from '../bots/bot-run-turn-watch'
import { requireStructuredHost } from '../bots/bot-structured-host'
import { closeSupersededLook } from '../bots/bot-superseded-look-close'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'
import { buildSquadManagerSystemPrompt } from './squad-manager-prompt'
import { publicSquadErrorText } from './squad-public-error'
import {
  SQUAD_MANAGER_SYSTEM_ROLE,
  pickSquadManagerEngine,
  requireSquadManagerBot,
  resolveSquadManagerEngines,
  writeSquadManagerSoul
} from './squad-manager-session'

export type SquadManagerAnswer =
  | { text: string; agent: BotAgent }
  | { failure: BotGroupHandoffFailure; reason?: string }

/** Settles when the turn ends or `signal` aborts it, and puts the conversation away after. */
export async function askSquadManagerOnce(
  runtime: OrcaRuntimeService,
  question: { title: string; prompt: string },
  signal: AbortSignal
): Promise<SquadManagerAnswer> {
  if (!runtime.bots.enabled()) {
    return { failure: 'bots-off' }
  }
  const engines = await resolveSquadManagerEngines(runtime).catch(() => null)
  const agent =
    engines &&
    pickSquadManagerEngine(engines, undefined, runtime.bots.systemBot(SQUAD_MANAGER_SYSTEM_ROLE))
  if (!agent) {
    return { failure: 'no-engine' }
  }
  const manager = await requireSquadManagerBot(runtime, agent)
  await writeSquadManagerSoul(manager, buildSquadManagerSystemPrompt())
  // An engine it can't use now is replaced for this answer only; the owner's pick stays.
  const own: Bot = manager.agent === agent ? manager : { ...manager, agent, launch: undefined }
  const host = await requireStructuredHost(runtime)
  const sessionId = randomUUID()
  // Before the conversation exists, so its launch already knows it gets no tools.
  runtime.lookAround.addReplyOnlySession(manager.id, sessionId)
  const sessions = runtimeBotAutomationSessions(runtime, { refuseDuringShutdown: true })
  const turns = watchBotTurnEnds(host)
  try {
    signal.throwIfAborted()
    const sent = await sessions.startConversation(
      { ...own, permissionMode: 'ask' },
      {
        sessionId,
        text: question.prompt,
        title: question.title,
        beforeFirstMessage: () => signal.throwIfAborted(),
        beforeDelivery: () => !signal.aborted,
        actsFor: { actsFor: [...OWNER_ACTS_FOR] }
      }
    )
    const stopped = new Promise<never>((_resolve, reject) => {
      const stop = (): void => reject(new Error('squad_question_stopped'))
      signal.addEventListener('abort', stop, { once: true })
      if (signal.aborted) {
        stop()
      }
    })
    const end = await Promise.race([turns.next(sent), stopped])
    if ('outcome' in end && end.outcome === 'success') {
      return { text: end.message, agent }
    }
    const error = 'outcome' in end ? end.error : undefined
    console.warn('[squad-manager] a question got no answer:', end)
    return { failure: 'failed', ...(error ? { reason: publicSquadErrorText(error) } : {}) }
  } finally {
    turns.dispose()
    // Not awaited: stopping an agent takes seconds the answer has no need to wait for.
    void stopUntilIdle({ stopTurn: botTurns.stop, turnRunning: botTurns.running }, sessionId)
      .then(() => sessions.release(sessionId))
      .then(() => closeSupersededLook(host, sessionId))
      .catch((error: unknown) =>
        console.warn('[squad-manager] could not close a question’s conversation:', error)
      )
  }
}
