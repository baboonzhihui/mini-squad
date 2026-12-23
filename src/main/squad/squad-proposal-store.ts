// Durable per-proposal landing record, scoped to this profile/owner and bound to the proposal content.
import { createHash } from 'node:crypto'
import { lstat, mkdir, readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import * as z from 'zod'
import { lazyZodSchema } from '../../shared/schema/lazy-zod-schema'
import { SquadProposalIdSchema } from '../../shared/bots/squad-proposal'
import { durableWriteTempPath, writeFileDurable } from '../filesystem/durable-file-write'
import { getProfileUserDataPath } from '../orca-profiles/profile-storage-paths'
import {
  assertSafeStorageDirectory,
  squadStorageChild,
  squadStorageLayout,
  type SquadStorageLayout
} from './squad-storage-path'

const RecordMemberSchema = lazyZodSchema(() =>
  z.object({
    key: z.string().max(64),
    botId: z.string().min(1).max(128)
  })
)

const OwnerScopeSchema = lazyZodSchema(() => z.string().regex(/^[a-f0-9]{16,64}$/))

const ProposalApplyRecordSchema = lazyZodSchema(() =>
  z.object({
    version: z.literal(1),
    ownerScope: OwnerScopeSchema,
    fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
    proposalId: SquadProposalIdSchema,
    groupName: z.string().min(1).max(128),
    projectId: z.string().min(1).max(256),
    members: z.array(RecordMemberSchema).max(32),
    groupId: z.string().min(1).max(128).optional(),
    updatedAt: z.number()
  })
)

export type SquadProposalApplyRecord = z.infer<typeof ProposalApplyRecordSchema>

export function defaultSquadProposalsRoot(): string {
  return join(getProfileUserDataPath(), 'mini-squad', 'PROPOSALS')
}

/** Binds idempotency records to this local profile/owner data directory. */
export function currentSquadProposalOwnerScope(): string {
  const dataRoot = resolve(getProfileUserDataPath()).replaceAll('\\', '/').toLowerCase()
  return createHash('sha256').update(dataRoot).digest('hex').slice(0, 32)
}

export function squadProposalRecordPath(
  root: string,
  ownerScope: string,
  proposalId: string
): string | null {
  if (!OwnerScopeSchema.safeParse(ownerScope).success) {
    return null
  }
  if (!SquadProposalIdSchema.safeParse(proposalId).success) {
    return null
  }
  return join(resolve(root), ownerScope, `${proposalId}.json`)
}

function errnoCode(error: unknown): string | undefined {
  return error && typeof error === 'object' && 'code' in error
    ? ((error as { code?: unknown }).code as string | undefined)
    : undefined
}

export class SquadProposalStore {
  private readonly baseLayout: SquadStorageLayout
  private readonly scopeLayout: SquadStorageLayout
  readonly ownerScope: string

  constructor(
    private readonly root: string = defaultSquadProposalsRoot(),
    ownerScope: string = currentSquadProposalOwnerScope()
  ) {
    if (!OwnerScopeSchema.safeParse(ownerScope).success) {
      throw new Error('非法方案作用域')
    }
    this.ownerScope = ownerScope
    this.baseLayout = squadStorageLayout(root, defaultSquadProposalsRoot(), 'mini-squad/PROPOSALS')
    this.scopeLayout = squadStorageChild(this.baseLayout, ownerScope)
  }

  async load(proposalId: string): Promise<SquadProposalApplyRecord | null> {
    const path = squadProposalRecordPath(this.root, this.ownerScope, proposalId)
    if (!path) {
      return null
    }
    if (!(await assertSafeStorageDirectory(this.scopeLayout))) {
      return null
    }
    let info
    try {
      info = await lstat(path)
    } catch (error) {
      if (errnoCode(error) === 'ENOENT') {
        return null
      }
      throw new Error('读取方案执行记录失败，请检查磁盘权限后重试')
    }
    if (!info.isFile() || info.isSymbolicLink() || info.size > 256 * 1024) {
      throw new Error('方案执行记录异常，请检查记录文件或使用新的 proposalId 后重试')
    }
    try {
      const text = await readFile(path, 'utf8')
      if (Buffer.byteLength(text, 'utf8') > 256 * 1024) {
        throw new Error('too large')
      }
      const parsed = ProposalApplyRecordSchema.safeParse(JSON.parse(text))
      if (
        !parsed.success ||
        parsed.data.proposalId !== proposalId ||
        parsed.data.ownerScope !== this.ownerScope
      ) {
        throw new Error('invalid record')
      }
      return parsed.data
    } catch {
      throw new Error('方案执行记录损坏，请检查记录文件或使用新的 proposalId 后重试')
    }
  }

  async save(record: SquadProposalApplyRecord): Promise<void> {
    if (record.ownerScope !== this.ownerScope) {
      throw new Error('方案执行记录作用域不匹配')
    }
    const path = squadProposalRecordPath(this.root, this.ownerScope, record.proposalId)
    if (!path) {
      throw new Error('非法方案 id，无法记录执行结果')
    }
    const validated = ProposalApplyRecordSchema.parse(record)
    try {
      await assertSafeStorageDirectory(this.baseLayout)
      await assertSafeStorageDirectory(this.scopeLayout)
      await mkdir(this.scopeLayout.directory, { recursive: true })
      await assertSafeStorageDirectory(this.baseLayout)
      await assertSafeStorageDirectory(this.scopeLayout)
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
