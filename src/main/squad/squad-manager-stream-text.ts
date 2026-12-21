// Pure helpers for reading live progress and friendly error text from manager turns.
import type { AgentJournalRenderItem } from '../../shared/agent-session/journal/agent-session-journal-types'
import type { BotRunUnavailable } from '../bots/bot-run-turn-watch'

export function refusalText(refusal: unknown): string {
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

export function assistantTextOfItem(item: AgentJournalRenderItem): string | null {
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

export function latestAssistantText(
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

export function formatUnavailableTurnMessage(reason: BotRunUnavailable): string {
  switch (reason) {
    case 'unread':
      return 'AI 回复被意外中断或未能读取结果，请重试。'
    case 'removed':
      return '本条消息在发送前被移除，请重试。'
    case 'edited':
      return '消息内容在发送前发生变更，请重试。'
    case 'shared':
      return '本条消息与其他轮次合并处理，未能读取独立回复，请重试。'
    case 'unattributed':
      return '未能定位本轮 AI 回复，请重试。'
  }
}
