// Streams one manager turn through the native-chat host: progress frames, turn-end result and cleanup.
import { randomUUID } from 'node:crypto'
import { setTimeout as sleep } from 'node:timers/promises'
import type { Bot } from '../../shared/bot-types'
import type { SquadManagerStreamFrame } from '../../shared/bots/squad-manager'
import type { AgentSessionSubscribeEvent } from '../../shared/agent-session/agent-session-wire'
import type { StructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-host'
import type { Delivered } from '../bots/bot-chat-delivery'
import { watchBotTurnEnds, type BotTurnEnd } from '../bots/bot-run-turn-watch'
import { cancelBotSessionTurn } from '../bots/bot-session-cancel'
import { mintAgentSessionOperationId } from '../runtime/orchestration/mailbox/structured-pointer/structured-pointer-operation-id'
import { publicSquadErrorText } from './squad-public-error'
import {
  formatUnavailableTurnMessage,
  latestAssistantText,
  refusalText
} from './squad-manager-stream-text'

export const SQUAD_MANAGER_SEND_TIMEOUT_MS = 10 * 60 * 1000
const SNAPSHOT_WAIT_MS = 1_500
const STOP_WAIT_MS = 10_000
const NOTICE_WAIT_STEPS = 15

export type SquadManagerTurnChats = {
  sendToChat: (
    botId: string,
    of: 'owner',
    text: string,
    from?: undefined,
    run?: { messageId: string; images?: readonly { path: string }[] }
  ) => Promise<Delivered>
}

export type SquadManagerTurnInput = {
  host: StructuredAgentSessionHost
  chats: SquadManagerTurnChats
  bot: Bot
  sessionId: string
  turnText: string
  images?: readonly { path: string }[]
  /** In place of sending `turnText`, such as a compaction, which is no message. */
  deliver?: () => Promise<Delivered>
  emit: (frame: SquadManagerStreamFrame) => void
  signal?: AbortSignal
  timeoutMs?: number
}

export type SquadManagerTurnResult =
  | { ok: true; replyText: string; progressText: string }
  | { ok: false; frame: SquadManagerStreamFrame }

type WaitOutcome =
  | { kind: 'end'; end: BotTurnEnd }
  | { kind: 'timeout' }
  | { kind: 'aborted' }
  | { kind: 'watch-error'; error: unknown }

async function awaitTurnEnd(
  next: () => Promise<BotTurnEnd>,
  timeoutMs: number,
  signal: AbortSignal | undefined
): Promise<WaitOutcome> {
  return new Promise<WaitOutcome>((resolve) => {
    let settled = false
    let timer: ReturnType<typeof setTimeout> | null = null
    let onAbort: (() => void) | null = null
    const finish = (value: WaitOutcome): void => {
      if (settled) {
        return
      }
      settled = true
      if (timer) {
        clearTimeout(timer)
      }
      if (signal && onAbort) {
        signal.removeEventListener('abort', onAbort)
      }
      resolve(value)
    }
    timer = setTimeout(() => finish({ kind: 'timeout' }), timeoutMs)
    if (signal) {
      onAbort = () => finish({ kind: 'aborted' })
      if (signal.aborted) {
        onAbort()
        return
      }
      signal.addEventListener('abort', onAbort, { once: true })
    }
    next()
      .then((end) => finish({ kind: 'end', end }))
      .catch((error: unknown) => finish({ kind: 'watch-error', error }))
  })
}

const cancelledFrame: SquadManagerStreamFrame = {
  type: 'error',
  code: 'cancelled',
  message: '已取消本次回答。'
}

/** Stops the turn and waits for it to end, so the next message starts a turn of its own. */
async function stopTurn(
  host: StructuredAgentSessionHost,
  sessionId: string,
  ended: Promise<unknown>
): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    await cancelBotSessionTurn(host, 'squad-manager-stop', sessionId)
    await Promise.race([
      ended.catch(() => undefined),
      new Promise<void>((resolve) => {
        timer = setTimeout(resolve, STOP_WAIT_MS)
      })
    ])
  } catch (error) {
    console.warn('[squad-manager] stopping the turn failed:', error)
  } finally {
    clearTimeout(timer)
  }
}

/** Sends the formatted turn (including live context) and waits for its completed reply. */
export async function runSquadManagerTurn(
  input: SquadManagerTurnInput
): Promise<SquadManagerTurnResult> {
  const { host, chats, bot, sessionId, turnText, emit, signal } = input
  if (signal?.aborted) {
    return { ok: false, frame: cancelledFrame }
  }
  let unsubscribe = (): void => {}
  let baselineSequence = 0
  let snapshotSeen = false
  let resolveSnapshot: (() => void) | null = null
  const snapshotReady = new Promise<void>((resolve) => {
    resolveSnapshot = resolve
  })
  const liveByItem = new Map<string, { sequence: number; text: string }>()
  let lastProgress = ''
  // An engine often says why it failed, such as a spent quota, only in a notice of its own.
  let lastNotice = ''
  const announceProgress = (text: string): void => {
    if (text && text !== lastProgress) {
      lastProgress = text
      emit({ type: 'progress', text })
    }
  }
  const onEvent = (event: AgentSessionSubscribeEvent): void => {
    if (event.type === 'end') {
      return
    }
    if (event.type === 'snapshot' || event.type === 'reset') {
      baselineSequence = event.page.items.reduce(
        (max, item) => Math.max(max, item.sequence),
        baselineSequence
      )
      snapshotSeen = true
      resolveSnapshot?.()
      resolveSnapshot = null
      return
    }
    if (event.type === 'batch') {
      for (const { body } of event.batch.items) {
        lastNotice = body.kind === 'status' ? body.text : lastNotice
      }
      announceProgress(latestAssistantText(event.batch.items, liveByItem, baselineSequence + 1))
    }
  }
  try {
    unsubscribe = await host.subscribe({
      id: `squad-manager:${randomUUID()}`,
      sessionId,
      emit: onEvent
    })
  } catch (error) {
    console.warn('[squad-manager] live progress subscription failed:', error)
  }
  if (!snapshotSeen) {
    await Promise.race([
      snapshotReady,
      new Promise<void>((resolve) => setTimeout(resolve, SNAPSHOT_WAIT_MS))
    ])
  }

  const watch = watchBotTurnEnds(host)
  try {
    const messageId = mintAgentSessionOperationId(Date.now())
    let delivered: Delivered
    try {
      delivered = await (input.deliver?.() ??
        chats.sendToChat(bot.id, 'owner', turnText, undefined, {
          messageId,
          ...(input.images?.length ? { images: input.images } : {})
        }))
    } catch (error) {
      return {
        ok: false,
        frame: {
          type: 'error',
          code: 'send_failed',
          message: `发送失败：${publicSquadErrorText(error)}`
        }
      }
    }
    if (delivered.outcome.kind === 'refused') {
      return {
        ok: false,
        frame: {
          type: 'error',
          code: 'turn_failed',
          message: `AI 引擎拒绝了本次请求：${refusalText(delivered.outcome.refusal)}`
        }
      }
    }
    const sendOutcome = delivered.outcome
    if (!('clientMessageId' in sendOutcome)) {
      return {
        ok: false,
        frame: { type: 'error', code: 'send_failed', message: 'AI 引擎未返回消息确认。' }
      }
    }
    const clientMessageId = sendOutcome.clientMessageId ?? messageId
    const turnSessionId = delivered.sessionId || sessionId
    const ended = watch.next({
      sessionId: turnSessionId,
      clientMessageId,
      fingerprint: delivered.fingerprint
    })
    const outcome = await awaitTurnEnd(
      () => ended,
      input.timeoutMs ?? SQUAD_MANAGER_SEND_TIMEOUT_MS,
      signal
    )
    if (outcome.kind === 'timeout' || outcome.kind === 'aborted') {
      await stopTurn(host, turnSessionId, ended)
    }
    if (outcome.kind === 'timeout') {
      return {
        ok: false,
        frame: { type: 'error', code: 'timeout', message: '回答超时，请稍后重试。' }
      }
    }
    if (outcome.kind === 'aborted') {
      return { ok: false, frame: cancelledFrame }
    }
    if (outcome.kind === 'watch-error') {
      return {
        ok: false,
        frame: {
          type: 'error',
          code: 'turn_failed',
          message: `等待 AI 回复失败：${publicSquadErrorText(outcome.error)}`
        }
      }
    }
    const end = outcome.end
    if ('unavailable' in end) {
      return {
        ok: false,
        frame: {
          type: 'error',
          code: 'turn_failed',
          message: formatUnavailableTurnMessage(end.unavailable)
        }
      }
    }
    if (end.outcome !== 'success') {
      const reason = end.error || end.message || (end.refusal ? refusalText(end.refusal) : '')
      // The notice lands just after the turn it explains.
      for (let wait = 0; !reason && !lastNotice && wait < NOTICE_WAIT_STEPS; wait += 1) {
        await sleep(100)
      }
      return {
        ok: false,
        frame: {
          type: 'error',
          code: 'turn_failed',
          message: publicSquadErrorText(reason || lastNotice, 'AI 回复失败，请重试。')
        }
      }
    }
    return { ok: true, replyText: end.message || lastProgress, progressText: lastProgress }
  } finally {
    watch.dispose()
    unsubscribe()
  }
}
