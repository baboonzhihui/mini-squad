// Durable per-proposal landing record so retrying `squad.proposal.apply` resumes instead of duplicating.
import { mkdir, readFile } from 'node:fs/promises'
import { join, relative, resolve } from 'node:path'
import * as z from 'zod'
import { SquadProposalIdSchema } from '../../shared/bots/squad-proposal'
import { durableWriteTempPath, writeFileDurable } from '../filesystem/durable-file-write'
import { getProfileUserDataPath } from '../orca-profiles/profile-storage-paths'

const RecordMemberSchema = z.object({
  key: z.string().max(64),
  botId: z.string().min(1).max(128)
})

const ProposalApplyRecordSchema = z.object({
  version: z.literal(1),
  proposalId: SquadProposalIdSchema,
  groupName: z.string().min(1).max(128),
  projectId: z.string().min(1).max(256),
  members: z.array(RecordMemberSchema).max(32),
  groupId: z.string().min(1).max(128).optional(),
  updatedAt: z.number()
})

export type SquadProposalApplyRecord = z.infer<typeof ProposalApplyRecordSchema>

export function defaultSquadProposalsRoot(): string {
  return join(getProfileUserDataPath(), 'mini-squad', 'PROPOSALS')
}

export function squadProposalRecordPath(root: string, proposalId: string): string | null {
  if (!SquadProposalIdSchema.safeParse(proposalId).success) {
    return null
  }
  const rootPath = resolve(root)
  const target = resolve(rootPath, `${proposalId}.json`)
  const rel = relative(rootPath, target)
  return rel === `${proposalId}.json` &&
    !rel.includes('..') &&
    !rel.includes('/') &&
    !rel.includes('\\')
    ? target
    : null
}

export class SquadProposalStore {
  constructor(private readonly root: string = defaultSquadProposalsRoot()) {}

  async load(proposalId: string): Promise<SquadProposalApplyRecord | null> {
    const path = squadProposalRecordPath(this.root, proposalId)
    if (!path) {
      return null
    }
    try {
      const text = await readFile(path, 'utf8')
      if (Buffer.byteLength(text, 'utf8') > 256 * 1024) {
        return null
      }
      const parsed = ProposalApplyRecordSchema.safeParse(JSON.parse(text))
      return parsed.success && parsed.data.proposalId === proposalId ? parsed.data : null
    } catch {
      return null
    }
  }

  async save(record: SquadProposalApplyRecord): Promise<void> {
    const path = squadProposalRecordPath(this.root, record.proposalId)
    if (!path) {
      throw new Error('非法方案 id，无法记录执行结果')
    }
    const validated = ProposalApplyRecordSchema.parse(record)
    try {
      await mkdir(this.root, { recursive: true })
      await writeFileDurable(
        durableWriteTempPath(path),
        path,
        `${JSON.stringify(validated, null, 2)}\n`
      )
    } catch {
      throw new Error('保存方案执行记录失败，请检查磁盘权限后重试')
    }
  }
}

export function defaultSquadProposalStore(): SquadProposalStore {
  return new SquadProposalStore()
}
