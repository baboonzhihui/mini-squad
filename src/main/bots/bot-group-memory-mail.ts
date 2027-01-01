import type { BotGroupRuntime } from './bot-group-runtime'
import { isBotAgentEnabled } from './bot-group-agent-enabled'
import type { MessageRow } from '../runtime/orchestration/db/orchestration-records'
import { BOT_ITEM_MAIL_SENDER } from '../../shared/bots/bot-item-mail-sender'

const PREFIX = 'memory-mail:'
const admissions = new WeakMap<BotGroupRuntime, Set<string>>()

export function memoryMailId(operationId: string): string | undefined {
  return operationId.startsWith(PREFIX) ? operationId.slice(PREFIX.length) : undefined
}

export function requiresGroupMailAdmission(mail: MessageRow): boolean {
  if (mail.reply_to) {
    return false
  }
  if (mail.type === 'handoff' || mail.type === 'question' || mail.type === 'dispatch') {
    return true
  }
  if (mail.from_handle === BOT_ITEM_MAIL_SENDER && mail.payload) {
    try {
      const payload: unknown = JSON.parse(mail.payload)
      return (
        typeof payload === 'object' &&
        payload !== null &&
        'groupAssignment' in payload &&
        payload.groupAssignment === true
      )
    } catch {
      return false
    }
  }
  return false
}

export function groupMailMustWait(
  groups: BotGroupRuntime,
  mail: MessageRow,
  groupId: string,
  sessionId: string,
  reserve: (operationId: string) => void
): boolean {
  if (!requiresGroupMailAdmission(mail) || groups.memoryQueue.hasAdmission(groupId)) {
    return false
  }
  const ready = admissions.get(groups) ?? new Set<string>()
  admissions.set(groups, ready)
  const operationId = PREFIX + mail.id
  if (ready.has(operationId)) {
    return false
  }
  if (!groups.memoryQueue.has(operationId)) {
    // A member that cannot run has no turn to queue; sending its mail reports why.
    if (!memberCanRun(groups, sessionId)) {
      return false
    }
    reserve(operationId)
    void groups.memoryQueue
      .wait({
        operationId,
        groupId,
        sequence: mail.sequence,
        createdAt: Date.parse(mail.created_at) || 0,
        source: 'mail',
        passWhenActive: mail.type === 'question',
        valid: () => {
          const row = groups.runtime.getOrchestrationDb().getMessageById(mail.id)
          const turn = groups.store.mailLine(sessionId, mail.id)?.turns[0]
          return (
            !!row &&
            !row.read &&
            !!groups.store.memberOf(sessionId) &&
            !!turn &&
            !turn.revoked &&
            turn.error === undefined &&
            turn.reply === undefined
          )
        }
      })
      .then((admitted) => {
        if (admitted) {
          ready.add(operationId)
          groups.runtime.redriveStructuredSessionMail?.(sessionId)
        }
      })
  }
  return true
}

function memberCanRun(groups: BotGroupRuntime, sessionId: string): boolean {
  const botId = groups.store.memberOf(sessionId)?.member.botId
  const bot = groups.runtime.bots.list().find((entry) => entry.id === botId)
  return !!bot && !bot.paused && isBotAgentEnabled(groups.runtime, bot.agent)
}

export function finishGroupMailAdmission(groups: BotGroupRuntime, mailId: string): void {
  const operationId = PREFIX + mailId
  admissions.get(groups)?.delete(operationId)
  if (groups.store.pendingContext(operationId) !== null) {
    groups.store.delivered([operationId])
  }
}
