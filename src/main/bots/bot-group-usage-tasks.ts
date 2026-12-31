// Which task each stretch of a member's chat served: a person's post, with the hand-offs, mail,
// answers and worker reports that followed from it.
import { BOT_ITEM_MAIL_ID_PREFIX } from '../../shared/bots/bot-item-note-runs'
import { botGroupTurnSpans, type BotGroupTurnSpan } from '../../shared/bots/bot-group-turn-spans'
import type { BotGroupMessage } from '../../shared/bots/bot-group'
import type { BotGroupRuntime } from './bot-group-runtime'
import { mailOperation } from './bot-group-mail-root'
import { requireStructuredHost } from './bot-structured-host'
import { taskSpans, type TaskSpan } from './bot-group-task-spans'

async function turnsSince(
  groups: BotGroupRuntime,
  chatId: string,
  since: number
): Promise<BotGroupTurnSpan[]> {
  try {
    const reads = await (await requireStructuredHost(groups.runtime)).journalReads(chatId)
    const { snapshot } = await reads.operationWindow({
      observedSince: since,
      anchorsOnly: true,
      turnShape: true,
      withoutToolOutput: true
    })
    return botGroupTurnSpans(snapshot)
  } catch (error) {
    // Its calls still count, under no task.
    console.warn('[group-usage] could not read a chat’s turns:', error)
    return []
  }
}

export class BotGroupUsageTasks {
  private readonly byOperation = new Map<string, Promise<string | null>>()

  constructor(
    private readonly groups: BotGroupRuntime,
    private readonly groupId: string
  ) {}

  /** What the chat worked on since `since`, the turn running then included. */
  async spans(chatId: string, since: number): Promise<TaskSpan[]> {
    const turns = await turnsSince(this.groups, chatId, since)
    return taskSpans(
      await Promise.all(
        turns.map(async (turn) => ({
          startedAt: turn.startedAt,
          completedAt: turn.completedAt,
          taskId: await this.taskOf(turn.operationId),
          joined: await Promise.all(
            turn.joined.map(async ({ at, operationId }) => ({
              at,
              taskId: await this.taskOf(operationId)
            }))
          )
        }))
      )
    )
  }

  private taskOf(operationId: string | null): Promise<string | null> {
    if (operationId === null) {
      return Promise.resolve(null)
    }
    let task = this.byOperation.get(operationId)
    if (!task) {
      task = this.readTaskOf(operationId)
      this.byOperation.set(operationId, task)
    }
    return task
  }

  private async readTaskOf(operationId: string): Promise<string | null> {
    const { store } = this.groups
    const message = store.operationMessage(operationId)
    if (message?.groupId !== this.groupId) {
      return null
    }
    const root = message.rootRequestId ? store.message(message.rootRequestId) : message
    if (!root || root.author.kind === 'owner') {
      return root?.id ?? null
    }
    // The room starts these lines as requests of their own; each still follows from an earlier turn.
    const before = root.fromItems
      ? await this.askingOperation(root)
      : root.fromReports
        ? this.reportedOperation(root)
        : null
    // An earlier line's turn, so this never comes back to one still being read.
    return before !== null && before.sequence < root.sequence
      ? this.taskOf(before.operationId)
      : null
  }

  private operationAt(operationId: string | null) {
    const message = operationId === null ? null : this.groups.store.operationMessage(operationId)
    return operationId !== null && message ? { operationId, sequence: message.sequence } : null
  }

  /** The turn that last wrote to the item its owner then changed or answered. */
  private async askingOperation(line: BotGroupMessage) {
    const [mailId] = mailIdsOf(line)
    const eventId = mailId?.startsWith(BOT_ITEM_MAIL_ID_PREFIX)
      ? /^e?(\d+)$/.exec(mailId.slice(BOT_ITEM_MAIL_ID_PREFIX.length))?.[1]
      : undefined
    const asked =
      eventId === undefined
        ? null
        : await this.groups.runtime.botItems.store().botEventBefore(Number(eventId))
    if (asked?.actor.kind !== 'bot') {
      return null
    }
    const turns = await turnsSince(this.groups, asked.actor.chatId, asked.createdAt)
    const turn = turns.findLast(
      ({ startedAt, completedAt }) =>
        startedAt <= asked.createdAt && asked.createdAt <= (completedAt ?? Infinity)
    )
    return this.operationAt(turn?.operationId ?? null)
  }

  /** The turn that started the worker, or asked the other computer, that then reported. */
  private reportedOperation(line: BotGroupMessage) {
    const [mailId] = mailIdsOf(line)
    const mail =
      mailId === undefined
        ? undefined
        : this.groups.runtime.getOrchestrationDb().getMessageById(mailId)
    return this.operationAt(mail ? mailOperation(this.groups, mail) : null)
  }
}

/** A mail line's id is `mail:<chat>:<mail ids>[#n]`. */
function mailIdsOf({ id }: Pick<BotGroupMessage, 'id'>): string[] {
  const ids = id.startsWith('mail:') ? id.split(':')[2] : undefined
  return ids?.split('#', 1)[0]?.split(',') ?? []
}
