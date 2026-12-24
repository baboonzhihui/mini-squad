// Persistent transcript for the single system Squad manager conversation.
import { randomUUID } from 'node:crypto'
import { lstat, mkdir, readFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import * as z from 'zod'
import { BOT_AGENTS, type BotAgent } from '../../shared/bot-types'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import type { SquadManagerHistoryMessage } from '../../shared/bots/squad-manager'
import { parseSquadManagerReply } from '../../shared/bots/squad-manager-reply'
import { SquadProposalSchema } from '../../shared/bots/squad-proposal'
import { SquadRoleActionSchema } from '../../shared/bots/squad-role-action'
import { durableWriteTempPath, writeFileDurable } from '../filesystem/durable-file-write'
import { getProfileUserDataPath } from '../orca-profiles/profile-storage-paths'
import {
  assertSafeStorageDirectory,
  squadStorageLayout,
  type SquadStorageLayout
} from './squad-storage-path'

export const SQUAD_MANAGER_HISTORY_MAX_MESSAGES = 200
export const SQUAD_MANAGER_HISTORY_MAX_BYTES = 2 * 1024 * 1024

const HistoryMessageSchema = lazyZodSchema(() =>
  z.object({
    id: z.string().min(1).max(128),
    role: z.enum(['user', 'assistant']),
    text: z.string().max(100_000),
    createdAt: z.number(),
    agent: z.enum(BOT_AGENTS).optional().catch(undefined),
    displayText: z.string().max(100_000).optional(),
    proposal: SquadProposalSchema.optional(),
    proposalError: z.string().max(4_000).optional(),
    roleAction: SquadRoleActionSchema.optional(),
    roleActionError: z.string().max(4_000).optional()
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
      throw new Error('保存管理员会话历史失败，请检查磁盘权限后重试')
    }
  }

  async append(message: SquadManagerHistoryMessage): Promise<SquadManagerHistoryMessage[]> {
    return this.appendMany([message])
  }

  async appendMany(
    entries: readonly SquadManagerHistoryMessage[]
  ): Promise<SquadManagerHistoryMessage[]> {
    const messages = [...(await this.load()), ...entries].slice(-SQUAD_MANAGER_HISTORY_MAX_MESSAGES)
    await this.save(messages)
    return messages
  }

  /**
   * Files the owner's question before it is answered, and returns what came before it. Retrying an
   * unanswered question keeps its place.
   */
  async fileQuestion(text: string): Promise<SquadManagerHistoryMessage[]> {
    const messages = await this.load()
    const last = messages.at(-1)
    if (last?.role === 'user' && last.text === text) {
      return messages.slice(0, -1)
    }
    await this.append({ id: randomUUID(), role: 'user', text, createdAt: Date.now() })
    return messages
  }

  async clear(): Promise<void> {
    await this.save([])
  }
}

/** The saved conversation `agent` knows none of until it has answered in it. */
export function unheardBy(
  agent: BotAgent,
  earlier: readonly SquadManagerHistoryMessage[]
): readonly SquadManagerHistoryMessage[] {
  const engine = earlier.findLast((message) => message.role === 'assistant')?.agent
  return engine === undefined || engine === agent ? [] : earlier
}

/** A finished reply as the conversation keeps it, with the cards it carried. */
export function squadManagerReplyMessage(
  agent: BotAgent,
  replyText: string
): SquadManagerHistoryMessage {
  const parsed = parseSquadManagerReply(replyText)
  return {
    id: randomUUID(),
    role: 'assistant',
    text: replyText,
    createdAt: Date.now(),
    agent: agent,
    displayText: parsed.displayText,
    // The model repeats ids, some copied from the prompt's own example, so they are minted here.
    ...(parsed.proposal
      ? { proposal: { ...parsed.proposal, proposalId: `team-${randomUUID()}` } }
      : {}),
    ...(parsed.proposalError ? { proposalError: parsed.proposalError } : {}),
    ...(parsed.roleAction
      ? { roleAction: { ...parsed.roleAction, actionId: `role-${randomUUID()}` } }
      : {}),
    ...(parsed.roleActionError ? { roleActionError: parsed.roleActionError } : {})
  }
}

export function defaultSquadManagerHistoryStore(): SquadManagerHistoryStore {
  return new SquadManagerHistoryStore()
}
