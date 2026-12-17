// Persistent transcript for the single system Squad manager conversation.
import { mkdir, readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import * as z from 'zod'
import type { SquadManagerHistoryMessage } from '../../shared/bots/squad-manager'
import { SquadProposalSchema } from '../../shared/bots/squad-proposal'
import { durableWriteTempPath, writeFileDurable } from '../filesystem/durable-file-write'
import { getProfileUserDataPath } from '../orca-profiles/profile-storage-paths'

export const SQUAD_MANAGER_HISTORY_MAX_MESSAGES = 200
export const SQUAD_MANAGER_HISTORY_MAX_BYTES = 2 * 1024 * 1024

const HistoryMessageSchema = z.object({
  id: z.string().min(1).max(128),
  role: z.enum(['user', 'assistant']),
  text: z.string().max(100_000),
  createdAt: z.number(),
  displayText: z.string().max(100_000).optional(),
  proposal: SquadProposalSchema.optional(),
  proposalError: z.string().max(4_000).optional()
})

const HistoryFileSchema = z.object({
  version: z.literal(1),
  messages: z.array(HistoryMessageSchema).max(SQUAD_MANAGER_HISTORY_MAX_MESSAGES * 2)
})

export function defaultSquadManagerHistoryPath(): string {
  return join(getProfileUserDataPath(), 'mini-squad', 'manager', 'history.json')
}

export class SquadManagerHistoryStore {
  constructor(private readonly file: string = defaultSquadManagerHistoryPath()) {}

  async load(): Promise<SquadManagerHistoryMessage[]> {
    try {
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
      await mkdir(dirname(this.file), { recursive: true })
      await writeFileDurable(
        durableWriteTempPath(this.file),
        this.file,
        `${JSON.stringify({ version: 1, messages }, null, 2)}\n`
      )
    } catch {
      throw new Error('保存管理员会话历史失败，请检查磁盘权限后重试')
    }
  }

  async append(message: SquadManagerHistoryMessage): Promise<SquadManagerHistoryMessage[]> {
    const messages = [...(await this.load()), message].slice(-SQUAD_MANAGER_HISTORY_MAX_MESSAGES)
    await this.save(messages)
    return messages
  }

  async clear(): Promise<void> {
    await this.save([])
  }
}

export function defaultSquadManagerHistoryStore(): SquadManagerHistoryStore {
  return new SquadManagerHistoryStore()
}
