// Persistent transcript for the single system Squad manager conversation.
import { randomUUID } from 'node:crypto'
import { lstat, mkdir, readFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import * as z from 'zod'
import { BOT_AGENTS, type BotAgent } from '../../shared/bot-types'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import type { SquadManagerHistoryMessage, SquadManagerImage } from '../../shared/bots/squad-manager'
import {
  parseSquadManagerReply,
  type SquadManagerReplyParsed
} from '../../shared/bots/squad-manager-reply'
import { SquadBotActionSchema } from '../../shared/bots/squad-bot-action'
import { SquadMemoryNoteSchema } from '../../shared/bots/squad-memory-note'
import { SquadProposalSchema } from '../../shared/bots/squad-proposal'
import type { TidyUpChat } from '../bots/bot-memory-tidy-up'
import { runKeyedSerializedOperation } from '../../shared/concurrency/keyed-serialized-operations'
import { durableWriteTempPath, writeFileDurable } from '../filesystem/durable-file-write'
import { getProfileUserDataPath } from '../orca-profiles/profile-storage-paths'
import {
  assertSafeStorageDirectory,
  squadStorageLayout,
  type SquadStorageLayout
} from './squad-storage-path'

export const SQUAD_MANAGER_HISTORY_MAX_MESSAGES = 200
export const SQUAD_MANAGER_HISTORY_MAX_BYTES = 2 * 1024 * 1024
/** So busy groups never push the owner's conversation out. */
const ARBITRATION_RECORDS_MAX = 40

/** By file: a judgement ends while the owner may be talking, and neither may drop the other's line. */
const writes = new Map<string, Promise<void>>()

const HistoryMessageSchema = lazyZodSchema(() =>
  z.object({
    id: z.string().min(1).max(128),
    role: z.enum(['user', 'assistant']),
    text: z.string().max(100_000),
    images: z
      .array(z.object({ path: z.string().min(1).max(4096), name: z.string().max(512) }))
      .optional()
      .catch(undefined),
    createdAt: z.number(),
    agent: z.enum(BOT_AGENTS).optional().catch(undefined),
    sessionId: z.string().max(200).optional().catch(undefined),
    displayText: z.string().max(100_000).optional(),
    // A card an earlier release wrote reads as none, so its message keeps its words.
    proposal: SquadProposalSchema.optional().catch(undefined),
    proposalError: z.string().max(4_000).optional(),
    botAction: SquadBotActionSchema.optional().catch(undefined),
    botActionError: z.string().max(4_000).optional(),
    memory: SquadMemoryNoteSchema.optional().catch(undefined),
    arbitration: z
      .object({
        groupId: z.string(),
        outcome: z.enum(['continued', 'redirected', 'needs-you'])
      })
      .optional()
      .catch(undefined),
    command: z.literal('compact').optional().catch(undefined)
  })
)

const HistoryFileSchema = lazyZodSchema(() =>
  z.object({
    version: z.literal(1),
    messages: z.array(HistoryMessageSchema).max(SQUAD_MANAGER_HISTORY_MAX_MESSAGES * 2)
  })
)

export function defaultSquadManagerHistoryPath(): string {
  return join(getProfileUserDataPath(), 'mini-squad', 'manager', 'history.json')
}

export class SquadManagerHistoryStore {
  private readonly layout: SquadStorageLayout

  constructor(private readonly file: string = defaultSquadManagerHistoryPath()) {
    const directory = dirname(resolve(file))
    this.layout = squadStorageLayout(
      directory,
      dirname(defaultSquadManagerHistoryPath()),
      'mini-squad/manager'
    )
  }

  async load(): Promise<SquadManagerHistoryMessage[]> {
    try {
      if (!(await assertSafeStorageDirectory(this.layout))) {
        return []
      }
      const info = await lstat(this.file)
      if (!info.isFile() || info.isSymbolicLink() || info.size > SQUAD_MANAGER_HISTORY_MAX_BYTES) {
        return []
      }
      const text = await readFile(this.file, 'utf8')
      if (Buffer.byteLength(text, 'utf8') > SQUAD_MANAGER_HISTORY_MAX_BYTES) {
        return []
      }
      const parsed = HistoryFileSchema.safeParse(JSON.parse(text))
      return parsed.success ? parsed.data.messages : []
    } catch {
      return []
    }
  }

  async save(messages: readonly SquadManagerHistoryMessage[]): Promise<void> {
    try {
      await assertSafeStorageDirectory(this.layout)
      await mkdir(this.layout.directory, { recursive: true })
      await assertSafeStorageDirectory(this.layout)
      await writeFileDurable(
        durableWriteTempPath(this.file),
        this.file,
        `${JSON.stringify({ version: 1, messages }, null, 2)}\n`
      )
    } catch (error) {
      if (
        error instanceof Error &&
        (error.message === '存储路径不能包含符号链接或目录联接' ||
          error.message === '存储目录无效' ||
          error.message === '存储目录越界' ||
          error.message === '无法验证存储目录，请检查权限后重试')
      ) {
        throw error
      }
      throw new Error('保存聊天记录失败，请检查磁盘权限后重试')
    }
  }

  async append(message: SquadManagerHistoryMessage): Promise<SquadManagerHistoryMessage[]> {
    return this.appendMany([message])
  }

  async appendMany(
    entries: readonly SquadManagerHistoryMessage[]
  ): Promise<SquadManagerHistoryMessage[]> {
    return this.change((messages) => [...messages, ...entries])
  }

  private change(
    next: (messages: SquadManagerHistoryMessage[]) => SquadManagerHistoryMessage[]
  ): Promise<SquadManagerHistoryMessage[]> {
    return runKeyedSerializedOperation(writes, this.file, async () => {
      const loaded = await this.load()
      const changed = next(loaded)
      if (changed === loaded) {
        return loaded
      }
      const kept = new Set(
        changed.filter((message) => message.arbitration).slice(-ARBITRATION_RECORDS_MAX)
      )
      const messages = changed
        .filter((message) => !message.arbitration || kept.has(message))
        .slice(-SQUAD_MANAGER_HISTORY_MAX_MESSAGES)
      await this.save(messages)
      return messages
    })
  }

  /**
   * Files the owner's question before it is answered, and returns the conversation before it.
   * Retrying an unanswered question keeps its place.
   */
  async fileQuestion(
    text: string,
    images: readonly SquadManagerImage[] = []
  ): Promise<SquadManagerHistoryMessage[]> {
    let earlier: SquadManagerHistoryMessage[] = []
    await this.change((messages) => {
      const talk = squadManagerTalk(messages)
      const last = talk.at(-1)
      if (
        last?.role === 'user' &&
        last.text === text &&
        (last.images?.length ?? 0) === images.length
      ) {
        earlier = talk.slice(0, -1)
        return messages
      }
      earlier = talk
      return [
        ...messages,
        {
          id: randomUUID(),
          role: 'user',
          text,
          ...(images.length > 0 ? { images: [...images] } : {}),
          createdAt: Date.now()
        }
      ]
    })
    return earlier
  }
}

/** What the owner and the manager said to each other, without the records of what it judged and the
 *  commands it ran. */
export function squadManagerTalk(
  messages: readonly SquadManagerHistoryMessage[]
): SquadManagerHistoryMessage[] {
  return messages.filter((message) => !message.arbitration && !message.command)
}

/** The saved conversation as far as this session has not heard it: all of it until it has answered,
 *  since an answer means it was told what came before. */
export function unheardIn(
  session: { id: string; agent: BotAgent },
  earlier: readonly SquadManagerHistoryMessage[]
): readonly SquadManagerHistoryMessage[] {
  const last = earlier.findLast((message) => message.role === 'assistant')
  if (!last) {
    return []
  }
  // Answers saved by earlier releases name no session, or no engine either.
  const heard =
    (last.agent === undefined || last.agent === session.agent) &&
    (last.sessionId === undefined || last.sessionId === session.id)
  return heard ? [] : earlier
}

/** A finished reply as the conversation keeps it, with the cards it carried. */
export function squadManagerReplyMessage(
  session: { id: string; agent: BotAgent },
  replyText: string,
  parsed: SquadManagerReplyParsed = parseSquadManagerReply(replyText)
): SquadManagerHistoryMessage {
  return {
    id: randomUUID(),
    role: 'assistant',
    text: replyText,
    createdAt: Date.now(),
    agent: session.agent,
    sessionId: session.id,
    displayText: parsed.displayText,
    // The model repeats ids, some copied from the prompt's own example, so they are minted here.
    ...(parsed.proposal
      ? { proposal: { ...parsed.proposal, proposalId: `team-${randomUUID()}` } }
      : {}),
    ...(parsed.proposalError ? { proposalError: parsed.proposalError } : {}),
    ...(parsed.botAction
      ? { botAction: { ...parsed.botAction, actionId: `bot-${randomUUID()}` } }
      : {}),
    ...(parsed.botActionError ? { botActionError: parsed.botActionError } : {}),
    ...(parsed.memory ? { memory: parsed.memory } : {})
  }
}

/** The conversation since `since` as the nightly tidy-up reads it: the words alone. An engine session
 *  holds each message wrapped in how the groups stood then, which is no memory to keep. */
export async function squadManagerChatsSince(
  since: number,
  store: SquadManagerHistoryStore = defaultSquadManagerHistoryStore()
): Promise<TidyUpChat[]> {
  const lines = squadManagerTalk(await store.load())
    .filter((message) => message.createdAt >= since)
    .map((message) => ({
      by: message.role === 'user' ? ('owner' as const) : ('bot' as const),
      text: message.displayText ?? message.text
    }))
    .filter((line) => line.text.trim() !== '')
  return lines.some((line) => line.by === 'owner') ? [{ title: null, lines }] : []
}

export function defaultSquadManagerHistoryStore(): SquadManagerHistoryStore {
  return new SquadManagerHistoryStore()
}
