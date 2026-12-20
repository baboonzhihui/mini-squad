// Streams one manager turn through the native-chat host: progress frames, turn-end result and cleanup.
import { randomUUID } from 'node:crypto'
import type { Bot } from '../../shared/bot-types'
import type { SquadManagerStreamFrame } from '../../shared/bots/squad-manager'
import type { AgentJournalRenderItem } from '../../shared/agent-session/journal/agent-session-journal-types'
import type { AgentSessionSubscribeEvent } from '../../shared/agent-session/agent-session-wire'
import type { StructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-host'
import type { Delivered } from '../bots/bot-chat-delivery'
import { watchBotTurnEnds, type BotTurnEnd } from '../bots/bot-run-turn-watch'
import { mintAgentSessionOperationId } from '../runtime/orchestration/mailbox/structured-pointer/structured-pointer-operation-id'
import { publicSquadErrorText } from './squad-public-error'

export const SQUAD_MANAGER_SEND_TIMEOUT_MS = 10 * 60 * 1000
const SNAPSHOT_WAIT_MS = 1_500

export type SquadManagerTurnChats = {
  sendToChat: (
    botId: string,
    of: 'owner',
    text: string,
    from?: undefined,
    run?: { messageId: string }
  ) => Promise<Delivered>
}

export type SquadManagerTurnInput = {
  host: StructuredAgentSessionHost
  chats: SquadManagerTurnChats
  bot: Bot
  sessionId: string
  turnText: string
  emit: (frame: SquadManagerStreamFrame) => void
  signal?: AbortSignal
  timeoutMs?: number
}

export type SquadManagerTurnResult =
  | { ok: true; replyText: string; progressText: string }
  | { ok: false; frame: SquadManagerStreamFrame }

function refusalText(refusal: unknown): string {
  if (typeof refusal === 'string' && refusal.trim()) {
    return refusal
  }
  if (refusal && typeof refusal === 'object') {
    for (const key of ['message', 'reason', 'code'] as const) {
      const value = (refusal as Record<string, unknown>)[key]
      if (typeof value === 'string' && value.trim()) {
        return value
      }
    }
    try {
      return JSON.stringify(refusal)
    } catch {
      // fall through to the generic refusal
    }
  }
  return 'AI 引擎拒绝了本次请求'
}

function assistantTextOfItem(item: AgentJournalRenderItem): string | null {
  if (item.agentId !== undefined) {
    return null
  }
  const { body } = item
  if (body.kind !== 'message' || body.role !== 'assistant') {
    return null
  }
  const text = body.blocks
    .map((block) => (block.type === 'text' && typeof block.text === 'string' ? block.text : ''))
    .join('')
  return text.trim() ? text : null
}

function latestAssistantText(
  items: readonly AgentJournalRenderItem[],
  liveByItem: Map<string, { sequence: number; text: string }>,
  minSequence: number
): string {
  for (const item of items) {
    const text = assistantTextOfItem(item)
    if (text !== null && item.sequence >= minSequence) {
      liveByItem.set(item.itemId, { sequence: item.sequence, text })
    }
  }
  let best: { sequence: number; text: string } | null = null
  for (const entry of liveByItem.values()) {
    if (!best || entry.sequence >= best.sequence) {
      best = entry
    }
  }
  return best?.text ?? ''
}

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

/** Sends the formatted turn (including live context) and waits for its completed reply. */
export async function runSquadManagerTurn(
  input: SquadManagerTurnInput
): Promise<SquadManagerTurnResult> {
  const { host, chats, bot, sessionId, turnText, emit, signal } = input
  let unsubscribe = (): void => {}
  let baselineSequence = 0
  let snapshotSeen = false
  let resolveSnapshot: (() => void) | null = null
  const snapshotReady = new Promise<void>((resolve) => {
    resolveSnapshot = resolve
  })
  const liveByItem = new Map<string, { sequence: number; text: string }>()
  let lastProgress = ''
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
      delivered = await chats.sendToChat(bot.id, 'owner', turnText, undefined, { messageId })
    } catch (error) {
      return {
        ok: false,
        frame: {
          type: 'error',
          code: 'send_failed',
          message: `发送给管理员 AI 失败：${publicSquadErrorText(error)}`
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
    const outcome = await awaitTurnEnd(
      () =>
        watch.next({
          sessionId: delivered.sessionId || sessionId,
          clientMessageId,
          fingerprint: delivered.fingerprint
        }),
      input.timeoutMs ?? SQUAD_MANAGER_SEND_TIMEOUT_MS,
      signal
    )
    if (outcome.kind === 'timeout') {
      watch.dispose()
      return {
        ok: false,
        frame: { type: 'error', code: 'timeout', message: '管理员 AI 回复超时，请稍后重试。' }
      }
    }
    if (outcome.kind === 'aborted') {
      watch.dispose()
      return {
        ok: false,
        frame: { type: 'error', code: 'cancelled', message: '已取消本次管理员 AI 请求。' }
      }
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
          message: `AI 回复未能完成（${end.unavailable}），请重试。`
        }
      }
    }
    if (end.outcome !== 'success') {
      return {
        ok: false,
        frame: {
          type: 'error',
          code: 'turn_failed',
          message: publicSquadErrorText(
            end.error || end.message || (end.refusal ? refusalText(end.refusal) : ''),
            'AI 回复失败，请重试。'
          )
        }
      }
    }
    return { ok: true, replyText: end.message || lastProgress, progressText: lastProgress }
  } finally {
    watch.dispose()
    unsubscribe()
  }
}
