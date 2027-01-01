// Groups and chats as their owner runs them, for an AI the owner lets operate this Squad.
import { randomUUID } from 'node:crypto'
import {
  describeAgentFailure,
  lastErrorRowFailure,
  type AgentFailureDescription
} from '../../shared/agent-conversations/agent-failure-reason'
import { describeBotTurnRejection } from '../../shared/bots/bot-turn-rejection-reason'
import {
  isBotGroupMemberSession,
  type BotGroup,
  type BotGroupMessage,
  type BotGroupTurn
} from '../../shared/bots/bot-group'
import type { AiGroupAction, AiUsageQuery } from '../../shared/rpc-contract/ai-access-params'
import { readBotGroupUsage } from '../bots/bot-group-usage'
import { readBotGroupTurnRows } from '../bots/bot-group-turn-rows'
import { runtimeBotGroups, type BotGroupRuntime } from '../bots/bot-group-runtime'
import { cancelBotSessionTurn } from '../bots/bot-session-cancel'
import { requireStructuredHost } from '../bots/bot-structured-host'
import { getStructuredAgentSessionHost } from '../native-chat/agent-session-wire/host/structured-agent-session-registry'
import type { OrcaRuntimeService } from '../runtime/orca-runtime'

const DEFAULT_READ_MESSAGES = 20

type Named = { id: string; name: string }

/** By id, else by name in any case; what there is, when nothing has it. */
export function findNamed<T extends Named>(kind: string, entries: readonly T[], wanted: string): T {
  const found = entries.find((entry) => entry.id === wanted)
  if (found) {
    return found
  }
  const named = entries.filter((entry) => entry.name.toLowerCase() === wanted.toLowerCase())
  if (named.length === 1) {
    return named[0]
  }
  if (named.length > 1) {
    const ids = named.map((entry) => entry.id).join(', ')
    throw new Error(`Several ${kind}s are called "${wanted}". Use an id: ${ids}`)
  }
  const names = entries.map((entry) => entry.name).join(', ')
  throw new Error(`No ${kind} is called "${wanted}". There is: ${names || 'none'}`)
}

function threadOf(group: BotGroup, wanted: string | undefined): string | undefined {
  return wanted === undefined
    ? undefined
    : findNamed(
        'thread',
        (group.threads ?? []).map(({ id, title }) => ({ id, name: title ?? '' })),
        wanted
      ).id
}

type DescribedTurnFailure = AgentFailureDescription & { outcome?: 'failure' }

function describeTurn(turn: BotGroupTurn, failureInfo?: DescribedTurnFailure) {
  const { outcome: failureOutcome, ...details } = failureInfo ?? {}
  return {
    bot: turn.botName,
    agent: turn.agent,
    /** Its own chat, for the steps behind a reply or a turn still running. */
    chat: turn.sessionId,
    outcome: turn.error ? 'failure' : (failureOutcome ?? turn.outcome ?? 'running'),
    reply: turn.answer ?? turn.reply ?? null,
    ...details
  }
}

function describeMessage(
  message: BotGroupMessage,
  failures?: ReadonlyMap<string, DescribedTurnFailure>
) {
  return {
    from: message.author.kind === 'owner' ? 'owner' : 'bot',
    at: new Date(message.createdAt).toISOString(),
    text: message.text,
    turns: message.turns.map((turn) => describeTurn(turn, failures?.get(turn.operationId)))
  }
}

async function readTurnRejection(
  host: NonNullable<ReturnType<typeof getStructuredAgentSessionHost>>,
  turn: BotGroupTurn
): Promise<DescribedTurnFailure | null> {
  if (!isBotGroupMemberSession(turn.sessionId)) {
    return null
  }
  const direct = await host.reads
    .submission(turn.sessionId, turn.operationId)
    .catch(() => undefined)
  const queued = direct
    ? null
    : await host.reads.queuedSendAnswer(turn.sessionId, turn.operationId).catch(() => null)
  const submission = direct ?? (queued && 'submission' in queued ? queued.submission : undefined)
  if (submission?.dispatchState !== 'rejected') {
    return null
  }
  return {
    outcome: 'failure',
    ...describeAgentFailure({
      failure: submission.rejection,
      agent: turn.agent,
      surface: 'rejection'
    })
  }
}

export async function describeFailedTurns(
  groups: BotGroupRuntime,
  groupId: string,
  threadId: string | undefined,
  messages: readonly BotGroupMessage[]
): Promise<Map<string, DescribedTurnFailure>> {
  const descriptions = new Map<string, DescribedTurnFailure>()
  const host = getStructuredAgentSessionHost()
  await Promise.all(
    messages.flatMap((message) =>
      message.turns.map(async (turn) => {
        if (turn.error) {
          descriptions.set(turn.operationId, describeBotTurnRejection(turn.failure))
          return
        }
        if (turn.outcome === undefined && turn.reply === undefined && host) {
          const rejected = await readTurnRejection(host, turn)
          if (rejected) {
            descriptions.set(turn.operationId, rejected)
          }
          return
        }
        if (turn.outcome !== 'failure') {
          return
        }
        try {
          const rows = await readBotGroupTurnRows(groups, groupId, turn.operationId, threadId)
          const lastError = lastErrorRowFailure(rows)
          const failure = lastError?.failure
          const isUsageLimit =
            typeof failure === 'object' &&
            failure !== null &&
            'kind' in failure &&
            failure.kind === 'usageLimitReached'
          const usageLimitContinue =
            isUsageLimit && host && isBotGroupMemberSession(turn.sessionId)
              ? await host.readUsageLimitContinue(turn.sessionId).catch(() => undefined)
              : undefined
          descriptions.set(
            turn.operationId,
            describeAgentFailure({
              failure,
              agent: turn.agent,
              usageLimitContinue,
              turnItemId: lastError?.turnItemId
            })
          )
        } catch {
          descriptions.set(turn.operationId, describeAgentFailure({ failure: undefined }))
        }
      })
    )
  )
  return descriptions
}

export async function runAiGroupAction(runtime: OrcaRuntimeService, action: AiGroupAction) {
  runtime.bots.assertEnabled()
  const groups = runtimeBotGroups(runtime)
  if (action.kind === 'create') {
    const bots = runtime.bots.list()
    const projects = runtime
      .listProjects()
      .map(({ id, displayName }) => ({ id, name: displayName }))
    const group = await groups.create({
      name: action.name,
      botIds: [...new Set(action.bots.map((bot) => findNamed('bot', bots, bot).id))],
      ...(action.project ? { projectId: findNamed('project', projects, action.project).id } : {})
    })
    return { group: { id: group.id, name: group.name } }
  }
  const group = findNamed('group', groups.store.list(), action.group)
  switch (action.kind) {
    case 'send': {
      const message = await groups.send({
        groupId: group.id,
        revision: group.revision,
        messageId: randomUUID(),
        text: action.text
      })
      const failures = await describeFailedTurns(groups, group.id, undefined, [message])
      return { sent: describeMessage(message, failures) }
    }
    case 'read': {
      const threadId = threadOf(group, action.thread)
      const { messages } = groups.read({ groupId: group.id, ...(threadId ? { threadId } : {}) })
      const recent = messages.slice(-(action.limit ?? DEFAULT_READ_MESSAGES))
      const failures = await describeFailedTurns(groups, group.id, threadId, recent)
      return {
        messages: recent.map((message) => describeMessage(message, failures))
      }
    }
    case 'stop': {
      const botId = action.bot && findNamed('bot', runtime.bots.list(), action.bot).id
      return { results: await groups.stop(group.id, botId, threadOf(group, action.thread)) }
    }
  }
}

/** What groups' bots used, by the names an AI knows them by. */
export async function readAiGroupUsage(
  runtime: OrcaRuntimeService,
  { group: wanted, thread, bot, tasks, since, until }: AiUsageQuery
) {
  runtime.bots.assertEnabled()
  const groups = runtimeBotGroups(runtime).store.list()
  const group = wanted === undefined ? undefined : findNamed('group', groups, wanted)
  if (thread !== undefined && !group) {
    throw new Error('Name the group the thread is in.')
  }
  const threadId =
    group && thread?.toLowerCase() === 'main' ? null : group && threadOf(group, thread)
  return readBotGroupUsage(runtime, {
    ...(group ? { groupId: group.id } : {}),
    ...(threadId === undefined ? {} : { threadId }),
    ...(bot ? { botId: findNamed('bot', runtime.bots.list(), bot).id } : {}),
    ...(tasks ? { taskIds: tasks } : {}),
    since,
    ...(until === undefined ? {} : { until })
  })
}

/** Stops the turn a chat is on. */
export async function stopAiChat(runtime: OrcaRuntimeService, sessionId: string) {
  return cancelBotSessionTurn(await requireStructuredHost(runtime), 'ai-access', sessionId)
}
