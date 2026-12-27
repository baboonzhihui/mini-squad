// Groups and chats as their owner runs them, for an AI the owner lets operate this Squad.
import { randomUUID } from 'node:crypto'
import type { BotGroup, BotGroupMessage } from '../../shared/bots/bot-group'
import type { AiGroupAction, AiUsageQuery } from '../../shared/rpc-contract/ai-access-params'
import { readBotGroupUsage } from '../bots/bot-group-usage'
import { runtimeBotGroups } from '../bots/bot-group-runtime'
import { cancelBotSessionTurn } from '../bots/bot-session-cancel'
import { requireStructuredHost } from '../bots/bot-structured-host'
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

function describeMessage(message: BotGroupMessage) {
  return {
    from: message.author.kind === 'owner' ? 'owner' : 'bot',
    at: new Date(message.createdAt).toISOString(),
    text: message.text,
    turns: message.turns.map((turn) => ({
      bot: turn.botName,
      agent: turn.agent,
      /** Its own chat, for the steps behind a reply or a turn still running. */
      chat: turn.sessionId,
      outcome: turn.error ? `failed: ${turn.error}` : (turn.outcome ?? 'running'),
      reply: turn.answer ?? turn.reply ?? null
    }))
  }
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
  if (action.kind === 'thread') {
    const { threadId } = await groups.newThread(group.id)
    return { group: { id: group.id, name: group.name }, thread: threadId }
  }
  const threadId = threadOf(group, action.thread)
  switch (action.kind) {
    case 'send': {
      const message = await groups.send({
        groupId: group.id,
        revision: group.revision,
        ...(threadId ? { threadId } : {}),
        messageId: randomUUID(),
        text: action.text
      })
      return { sent: describeMessage(message) }
    }
    case 'read': {
      const { messages } = groups.read({ groupId: group.id, ...(threadId ? { threadId } : {}) })
      return {
        messages: messages.slice(-(action.limit ?? DEFAULT_READ_MESSAGES)).map(describeMessage)
      }
    }
    case 'stop': {
      const botId = action.bot && findNamed('bot', runtime.bots.list(), action.bot).id
      return { results: await groups.stop(group.id, botId, threadId) }
    }
  }
}

/** What groups' bots used, by the names an AI knows them by. */
export async function readAiGroupUsage(
  runtime: OrcaRuntimeService,
  { group: wanted, thread, bot, since, until }: AiUsageQuery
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
    since,
    ...(until === undefined ? {} : { until })
  })
}

/** Stops the turn a chat is on. */
export async function stopAiChat(runtime: OrcaRuntimeService, sessionId: string) {
  return cancelBotSessionTurn(await requireStructuredHost(runtime), 'ai-access', sessionId)
}
